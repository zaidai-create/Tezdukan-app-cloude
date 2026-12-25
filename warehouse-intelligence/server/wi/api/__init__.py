"""The web server: everything a phone or a screen can ask for, behind one door.

It uses the database role wi_app. Every change of stock goes through a function of the database that
checks the sign-in and the right again; this program could not do it alone even if it wanted to."""

from __future__ import annotations

import ipaddress
import logging
from collections.abc import AsyncIterator, Awaitable, Callable, MutableMapping
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlsplit

import psycopg
from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, PlainTextResponse, Response
from pydantic import ValidationError
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware

from ..config import Settings, settings
from ..core.errors import in_language
from ..db import Database, RuleError
from . import cameras, do, door, eye, files, goods, look, office, paper
from .base import STATUS, Answer, Box, box_of, language_of

log = logging.getLogger("wi.web")

HEADERS = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}
LARGEST = 30_000_000
LARGEST_FILM = 2_000_000_000
HOOK = "/api/whatsapp"

Message = MutableMapping[str, Any]
Send = Callable[[Message], Awaitable[None]]


# --- the guard at the front ----------------------------------------------------------------------------------


class Guard:
    """Looks at every request before anything else does."""

    def __init__(self, app: Any, s: Settings):
        self.app, self.s = app, s

    async def __call__(self, scope: Message, receive: Any, send: Send) -> None:
        if scope["type"] != "http":
            if scope["type"] == "lifespan":
                await self.app(scope, receive, send)
            return  # there are no web sockets here
        if stop := self.stop(scope):
            await PlainTextResponse(stop[1], stop[0])(scope, receive, send)
            return

        async def with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                have = {k.lower() for k, _ in message["headers"]}
                message["headers"] = [*message["headers"], *((k.encode(), v.encode()) for k, v in HEADERS.items() if k.lower().encode() not in have)]
            await send(message)

        await self.app(scope, receive, with_headers)

    def stop(self, scope: Message) -> tuple[int, str] | None:
        headers = {k.decode("latin1").lower(): v.decode("latin1") for k, v in scope["headers"]}
        path, method = scope["path"], scope["method"]
        # The door to the internet leads to the WhatsApp hook and to nothing else.
        outside = self.s.outside_port and (scope.get("server") or ("", 0))[1] == self.s.outside_port
        if (outside or "tailscale-funnel-request" in headers) and path != HOOK:
            return 404, "Not found"
        if path == HOOK:
            return (413, "Too large") if _length(headers) > 3_000_000 else None
        if not self.known_host(headers.get("host", "")):
            # Another website can point its own name at this computer. Then the browser would let it in.
            return 421, "Open this page by the address of the warehouse computer."
        if method not in ("GET", "HEAD", "OPTIONS") and headers.get("x-from") != "wi":
            # A form on another website cannot send this header.
            return 403, "Not allowed"
        return (413, "Too large") if _length(headers) > (LARGEST_FILM if path == "/api/camera/film" else LARGEST) else None

    def known_host(self, host: str) -> bool:
        try:
            name = urlsplit(f"//{host}").hostname or ""
        except ValueError:
            return False
        try:
            ipaddress.ip_address(name)
        except ValueError:
            return bool(name) and ("." not in name or name.endswith((".local", ".lan", ".home.arpa", ".ts.net")) or name == urlsplit(self.s.public_url).hostname)
        return True


def _length(headers: dict[str, str]) -> int:
    n = headers.get("content-length", "0")
    return int(n) if n.isdigit() else LARGEST_FILM + 1


# --- what a problem looks like ------------------------------------------------------------------------------------


def _problem(request: Request, status: int, code: str, message: str, detail: Any = None) -> Answer:
    lang = language_of(request)
    if lang not in ("en", "ur"):
        lang = "en"
    return Answer({"error": {"code": code, "message": in_language(message, lang), "detail": detail or {}}}, status)


def _rule(request: Request, e: Exception) -> Response:
    assert isinstance(e, RuleError)
    return _problem(request, getattr(e, "status", None) or STATUS.get(e.code, 409), e.code, e.message, e.detail)


def _database(request: Request, e: Exception) -> Response:
    if isinstance(e, psycopg.errors.UniqueViolation):
        return _problem(request, 409, "taken", "This name is already used.")
    if isinstance(e, psycopg.errors.ForeignKeyViolation):
        if (e.diag.message_primary or "").startswith("insert"):  # points to something that does not exist
            return _problem(request, 404, "WI003", "This was not found.")
        return _problem(request, 409, "used", "This is still used elsewhere.")
    if isinstance(e, psycopg.errors.CheckViolation | psycopg.errors.NotNullViolation | psycopg.DataError):
        return _problem(request, 422, "WI005", "Something is missing or wrong in what was entered.")
    log.error("%s %s", request.method, request.url.path, exc_info=e)
    return _problem(request, 500, "broken", "Something went wrong here. Please try again.")


def _wrong_input(request: Request, e: Exception) -> Response:
    fields = sorted({str(x["loc"][-1]) for x in e.errors() if x.get("loc")}) if isinstance(e, ValidationError | RequestValidationError) else []
    return _problem(request, 422, "WI005", "Something is missing or wrong in what was entered.", {"fields": fields})


def _http(request: Request, e: Exception) -> Response:
    assert isinstance(e, HTTPException)
    return _problem(request, e.status_code, "WI003" if e.status_code == 404 else "http", "This was not found." if e.status_code == 404 else "Something went wrong here. Please try again.")


def _broken(request: Request, e: Exception) -> Response:
    return _problem(request, 500, "broken", "Something went wrong here. Please try again.")


# --- WhatsApp ---------------------------------------------------------------------------------------------------------

hook = APIRouter()


@hook.get(HOOK)
def whatsapp_hello(request: Request) -> Response:
    from ..whatsapp.webhook import hello

    q = request.query_params
    challenge = hello(box_of(request).s, q.get("hub.mode"), q.get("hub.verify_token"), q.get("hub.challenge"))
    return PlainTextResponse(challenge) if challenge is not None else PlainTextResponse("Not allowed", 403)


@hook.post(HOOK)
async def whatsapp_message(request: Request) -> Response:
    import json

    from starlette.concurrency import run_in_threadpool

    from ..whatsapp.webhook import genuine, take

    box, body = box_of(request), await request.body()
    if not genuine(box.s, body, request.headers.get("x-hub-signature-256")):
        return PlainTextResponse("Not allowed", 403)
    try:
        payload = json.loads(body)
    except ValueError:
        return PlainTextResponse("Not understood", 400)
    await run_in_threadpool(take, box.db, box.s, payload)
    return PlainTextResponse("ok")


# --- the app itself --------------------------------------------------------------------------------------------------------

pages = APIRouter()


@pages.get("/{path:path}")
def page(request: Request, path: str) -> Response:
    """The app. An address like /stock is not a file: the same page opens and shows it."""
    web = box_of(request).s.web.resolve()
    if path.startswith("api/"):
        raise HTTPException(404)
    file = (web / path).resolve()
    if path and file.is_relative_to(web) and file.is_file():
        for_ever = path.startswith("assets/")
        return FileResponse(file, headers={"Cache-Control": "public, max-age=31536000, immutable" if for_ever else "no-cache"})
    index = web / "index.html"
    if path.startswith("assets/") or not index.is_file():
        raise HTTPException(404)
    return FileResponse(index, headers={"Cache-Control": "no-cache"})


def create_app(s: Settings | None = None) -> FastAPI:
    s = s or settings()
    box = Box(Database(s.app_db, max_size=12), s)

    @asynccontextmanager
    async def life(_: FastAPI) -> AsyncIterator[None]:
        box.db.open()
        box.hub.open()
        try:
            yield
        finally:
            box.hub.close()
            box.db.close()

    app = FastAPI(title="Warehouse Intelligence", lifespan=life, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.box = box
    for part in (door.router, do.router, look.router, goods.router, paper.router, eye.router, cameras.router, files.router, office.router, hook, pages):
        app.include_router(part)
    for kind, handler in ((RuleError, _rule), (psycopg.Error, _database), (ValidationError, _wrong_input), (RequestValidationError, _wrong_input), (HTTPException, _http), (Exception, _broken)):
        app.add_exception_handler(kind, handler)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
    app.add_middleware(Guard, s=s)
    return app
