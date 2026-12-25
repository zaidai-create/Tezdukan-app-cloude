"""What every part of the web server shares: who is asking, how answers look, and what a problem says."""

from __future__ import annotations

import datetime as dt
import json
import time
import uuid
from collections.abc import Callable, Mapping
from dataclasses import asdict, dataclass, is_dataclass
from decimal import Decimal
from functools import cached_property
from typing import Annotated, Any

import psycopg
from fastapi import Depends, Request
from fastapi.responses import Response

from ..config import Settings
from ..core.reports import site_of
from ..db import Database, Row, RuleError, Tx
from .live import Hub

COOKIE = "wi_session"
STATUS = {"WI001": 401, "WI002": 403, "WI003": 404, "WI004": 409, "WI005": 422, "WI006": 409, "WI007": 409, "WI008": 409}


class Problem(RuleError):
    """Something the person has to know. The text exists in every language (`core/errors.py`)."""

    def __init__(self, code: str, message: str, detail: Row | None = None, status: int | None = None):
        super().__init__(code, message, detail)
        self.status = status or STATUS[code]


# --- answers ----------------------------------------------------------------------------------------------


def plain(value: Any) -> Any:
    """What the database gives, as JSON."""
    if isinstance(value, dt.datetime | dt.date):
        return value.isoformat()
    if isinstance(value, dt.time):
        return value.strftime("%H:%M")
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, bytes | memoryview):
        return bytes(value).hex()
    if isinstance(value, set | frozenset):
        return sorted(value)
    if is_dataclass(value) and not isinstance(value, type):
        return asdict(value)
    return str(value)


class Answer(Response):
    media_type = "application/json"

    def render(self, content: Any) -> bytes:
        return json.dumps(content, default=plain, ensure_ascii=False, separators=(",", ":")).encode()


# --- what the program holds, and one request ------------------------------------------------------------------


class Box:
    """Everything that lives as long as the web server runs."""

    def __init__(self, db: Database, s: Settings):
        self.db, self.s = db, s
        self.hub = Hub(db.url, s)
        self.eyes: dict[str, Row] = {}  # phones that are cameras: their key and where their pictures go
        self._seen: dict[str, float] = {}
        self._calls: dict[str, tuple[float, Call]] = {}

    def seen(self, token: str) -> None:
        """Remembers that this phone is still in use, at most every five minutes."""
        now = time.monotonic()
        if now - self._seen.get(token, -1e9) > 300:
            self._seen = {t: at for t, at in self._seen.items() if now - at < 300} | {token: now}
            self.db.call("session_seen", token)

    def glance(self, token: str, lang: str | None) -> Call:
        """For live pictures: who is asking is looked up again only every few seconds."""
        now = time.monotonic()
        at, call = self._calls.get(token, (-1e9, None))
        if call is None or now - at > 5:
            call = Call(self, token, lang)
            self._calls = {t: v for t, v in self._calls.items() if now - v[0] < 5} | {token: (now, call)}
        return call


class Call:
    """One request of a signed-in person."""

    def __init__(self, box: Box, token: str, lang: str | None):
        self.box, self.db, self.s, self.token = box, box.db, box.s, token
        self.person: Row = box.db.call("me", token)
        self.id: str = str(self.person["id"])
        self.can: frozenset[str] = frozenset(self.person.get("can") or ())
        self.lang = lang if lang in ("en", "ur") else self.person["language"] if self.person["language"] in ("en", "ur") else "en"
        box.seen(token)

    def need(self, *actions: str) -> None:
        """One of these rights is enough."""
        if not self.can.intersection(actions):
            raise Problem("WI002", "You are not allowed to do this.")

    def may(self, action: str) -> bool:
        return action in self.can

    @cached_property
    def site(self) -> Row:
        return site_of(self.db)

    @property
    def zone(self) -> str:
        return str(self.site["timezone"])


def box_of(request: Request) -> Box:
    return request.app.state.box


def language_of(request: Request) -> str | None:
    return request.headers.get("x-lang") or request.query_params.get("lang")


def call_of(request: Request) -> Call:
    token = request.cookies.get(COOKIE)
    if not token:
        raise Problem("WI001", "Please sign in again.")
    return Call(box_of(request), token, language_of(request))


B = Annotated[Box, Depends(box_of)]
C = Annotated[Call, Depends(call_of)]


def found(row: Row | None) -> Row:
    if row is None:
        raise Problem("WI003", "This was not found.")
    return row


def key_of(text: str) -> str:
    """An id from an address. Anything else simply does not exist."""
    try:
        return str(uuid.UUID(text))
    except ValueError:
        raise Problem("WI003", "This was not found.") from None


# --- doing something exactly once ---------------------------------------------------------------------------------


def once(c: Call, key: uuid.UUID | None, path: str, work: Callable[[Tx], Any]) -> Any:
    """Runs `work` in one transaction. A phone that lost its signal repeats the request with the same key
    and gets the first answer; the work is not done twice."""
    with c.db.tx() as tx:
        if key is None:
            return work(tx)
        if tx.one("insert into wi.request (key, person_id, path) values (%s, %s, %s) on conflict do nothing returning key", (key, c.id, path)) is None:
            old = tx.one("select person_id, path, response from wi.request where key = %s", (key,))
            if old is None or str(old["person_id"]) != c.id or old["path"] != path:
                raise Problem("WI005", "Something is missing or wrong in what was entered.")
            return old["response"]
        answer = json.loads(json.dumps(work(tx), default=plain))
        tx.run("update wi.request set response = %s where key = %s", (psycopg.types.json.Jsonb(answer), key))
        return answer


def changes(before: Mapping[str, Any], after: Mapping[str, Any], ignore: tuple[str, ...] = ("updated_at", "created_at", "search")) -> Row:
    """{"pieces_per_carton": [48, 24]}: what a person changed, for the log."""
    return {k: [before.get(k), v] for k, v in after.items() if k not in ignore and before.get(k) != v}


@dataclass(frozen=True)
class Page:
    """A stretch of a long list: `before` is the last row the screen already has."""

    before: str | None = None
    limit: int = 60


def page_of(before: str | None = None, limit: int = 60) -> Page:
    return Page(before, max(1, min(limit, 300)))


P = Annotated[Page, Depends(page_of)]


def being_counted(c: Call) -> set[str]:
    """Products whose number is hidden from those who count: a count that already knows the answer is
    worth nothing."""
    return set() if c.may("case.resolve") else {str(r["product_id"]) for r in c.db.all("select distinct product_id from wi.stock_count where state = 'asked'")}
