"""The door: who may come in. PINs are checked inside the database; this server never sees a stored one."""

from __future__ import annotations

import hmac
import ipaddress
import re
import secrets
from typing import Annotated

from fastapi import APIRouter, Request, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, StringConstraints

from .base import COOKIE, Answer, B, Box, C, Problem, box_of
from .do import Lang, Phone, Pin, Text

router = APIRouter()
DAYS = 30


@router.get("/api/door")
def door(request: Request, box: B) -> Answer:
    """What a phone needs before anybody signed in: the name of the warehouse and whose turn it is to tap."""
    site = box.db.one("select name, language from wi.site")
    people = box.db.all("select id, name, role::text as role, language from wi.person where active order by role, name") if site else []
    return Answer({"ready": bool(site), "site": site and site["name"], "language": site["language"] if site else "en", "people": people, "demo": box.s.demo or None,
                   "code": not site and (bool(box.s.setup_code.get_secret_value()) or not _here(request))})


class Setup(BaseModel):
    code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    site: Text
    name: Text
    pin: Pin
    phone: Phone = None
    language: Lang = "en"


@router.post("/api/setup")
def setup(request: Request, given: Setup) -> Answer:
    box = box_of(request)
    code = box.s.setup_code.get_secret_value()
    if not (hmac.compare_digest(given.code.encode(), code.encode()) if code else _here(request)):
        raise Problem("WI002", "The setup code is not right.")
    person = box.db.call("setup", given.site, given.name, given.pin, given.phone, given.language)
    if box.s.laptop:
        # Somebody tries the system out, at any hour: nothing counts as after hours, a missing record is told at
        # once, and there may be many questions. All of it can be changed under Settings.
        box.db.run("update wi.site set work_start = '00:00', work_end = '00:00', work_days = '{1,2,3,4,5,6,7}', settings = settings || %s", (Jsonb({"grace_minutes": 0, "questions_per_day": 100}),))
    return _enter(box, request, str(person), given.pin)


class SignIn(BaseModel):
    person: Annotated[str, StringConstraints(pattern=r"^[0-9a-f-]{36}$")]
    pin: Pin


@router.post("/api/sign-in")
def sign_in(request: Request, given: SignIn) -> Answer:
    return _enter(box_of(request), request, given.person, given.pin)


def _enter(box: Box, request: Request, person: str, pin: str) -> Answer:
    token = secrets.token_urlsafe(32)
    result = box.db.call("sign_in", person, pin, token, device_of(request.headers.get("user-agent", "")), DAYS)
    if not result["ok"]:
        if result["wait"]:
            raise Problem("WI001", "Too many wrong PINs. Please wait a moment.", {"wait": result["wait"]}, 429)
        raise Problem("WI001", "The PIN is not right.")
    answer = Answer({"id": result["person"]["id"], "name": result["person"]["name"]})
    # The page's own scripts cannot read this, and no other website can use it.
    answer.set_cookie(COOKIE, token, max_age=DAYS * 86400, httponly=True, samesite="strict", secure=box.s.public_url.startswith("https") and not _plain(request))
    return answer


@router.post("/api/sign-out")
def sign_out(request: Request) -> Response:
    if token := request.cookies.get(COOKIE):
        box_of(request).db.call("sign_out", token)
    answer = Answer(None)
    answer.delete_cookie(COOKIE, httponly=True, samesite="strict")
    return answer


@router.get("/api/me")
def me(c: C) -> Answer:
    """The person, what they may do, and which optional parts are switched on."""
    s, site = c.s, c.site
    return Answer({
        "person": {k: c.person[k] for k in ("id", "name", "role", "language", "badge_tag")}, "can": sorted(c.can),
        "site": {k: site[k] for k in ("name", "timezone", "language", "work_start", "work_end", "work_days")},
        "here": c.db.one("select started_at from wi.shift where person_id = %s and ended_at is null", (c.id,)),
        "on": {"whatsapp": bool(s.wa_phone_id and s.wa_token.get_secret_value()), "cloud": bool(s.anthropic_api_key.get_secret_value()), "push": s.push_public_key or None, "recorder": bool(s.nvr_user), "laptop": s.laptop},
    })


def _here(request: Request) -> bool:
    """Somebody sitting at this very computer."""
    return bool(request.client) and ipaddress.ip_address(request.client.host).is_loopback and "x-forwarded-for" not in request.headers


def _plain(request: Request) -> bool:
    """Opened by its number inside the warehouse, without the lock in the address line."""
    return request.url.scheme == "http" and request.headers.get("x-forwarded-proto", "http") == "http"


def device_of(agent: str) -> str:
    """`Chrome on Android`: enough for the owner to recognise a phone in the list."""
    system = next((name for sign, name in (("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Windows", "Windows"), ("Mac OS", "Mac"), ("Linux", "Linux")) if sign in agent), "?")
    browser = next((name for sign, name in (("Edg/", "Edge"), ("SamsungBrowser", "Samsung"), ("OPR/", "Opera"), ("Firefox", "Firefox"), ("Chrome", "Chrome"), ("Safari", "Safari")) if sign in agent), "?")
    model = re.search(r"Android [\d.]+; ([^;)]{2,30}?)(?: Build|\))", agent)
    return f"{browser}, {model[1]}" if model and model[1] != "K" else f"{browser}, {system}"
