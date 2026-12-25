"""Cameras: what they see now, how they are, how they are found, and how they are tied to the hall."""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import struct
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import unquote, urlsplit, urlunsplit
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, SecretStr, StringConstraints

from ..config import Settings, hide_login, remember
from ..core import reports
from ..db import Row, RuleError, Tx
from ..vision import now as live
from ..vision.album import newest_in
from ..vision.geometry import Floor
from .base import COOKIE, Answer, C, Call, Problem, box_of, changes, found, key_of, language_of
from .do import Id, Share, Text

router = APIRouter()

COLUMNS = "c.id, c.name, c.channel, c.kind, c.is_gate, c.enabled, c.read_tags, c.floor_points is not null as on_plan, h.status::text as status, h.since, h.checked_at, h.fps, h.looked_fps, h.sharpness, h.brightness, h.shift, h.clock_off_s"


# --- the list -------------------------------------------------------------------------------------------------


@router.get("/api/cameras")
def cameras(c: C) -> Answer:
    c.need("evidence.view", "camera.manage")
    return Answer(c.db.all(f"""select {COLUMNS}, c.gate_line, coalesce((select jsonb_agg(z.name order by z.name) from wi.camera_zone v join wi.zone z on z.id = v.zone_id where v.camera_id = c.id), '[]') as places
                                 from wi.camera c join wi.camera_state h on h.camera_id = c.id order by c.enabled desc, c.is_gate desc, c.name"""))


@router.get("/api/camera/{key}")
def camera(c: C, key: str) -> Answer:
    return Answer(_camera(c, key_of(key)))


def _camera(c: Call, key: str) -> Row:
    c.need("evidence.view", "camera.manage")
    db = c.db
    row = found(db.one(f"select {COLUMNS}, c.main_url, c.sub_url, c.floor_points, c.gate_line, c.view_set_at, h.detail from wi.camera c join wi.camera_state h on h.camera_id = c.id where c.id = %s", (key,)))
    if c.may("camera.manage"):
        row["detail"] = hide_login(row["detail"] or "") or None
    else:
        for k in ("main_url", "sub_url", "detail"):
            row.pop(k)
    row["zones"] = db.all("select v.zone_id as zone, z.name, z.kind::text as kind, v.shape from wi.camera_zone v join wi.zone z on z.id = v.zone_id where v.camera_id = %s order by z.name", (key,))
    row["gaps"] = db.all("select status::text as status, from_at, to_at from wi.camera_gap where camera_id = %s and from_at > now() - interval '30 days' order by from_at desc limit 100", (key,))
    row["seen"] = db.all("""select distinct on (v.zone_id) z.name as place, v.cartons, v.at from wi.visible_count v left join wi.zone z on z.id = v.zone_id where v.camera_id = %s and v.at > now() - interval '2 days' order by v.zone_id, v.at desc""", (key,))
    row["today"] = db.one("""select count(*) filter (where verdict not in ('no', 'auto_no'))::int as movements, max(started_at) as last from wi.movement m
                               where exists (select 1 from wi.movement_view v where v.movement_id = m.id and v.camera_id = %s) and m.started_at > now() - interval '24 hours'""", (key,))
    row["fits_within_m"] = _error(row["floor_points"])
    return row


def _error(points: Any) -> float | None:
    if not points:
        return None
    try:
        return round(Floor(points).error, 2)
    except ValueError:
        return None


# --- live pictures ----------------------------------------------------------------------------------------------


def glance_of(request: Request) -> Call:
    token = request.cookies.get(COOKIE)
    if not token:
        raise Problem("WI001", "Please sign in again.")
    return box_of(request).glance(token, language_of(request))


G = Annotated[Call, Depends(glance_of)]
OLD_S = 10.0  # an older picture is not "now"


def _newer(path: Path, after: float) -> tuple[float, bytes] | None:
    """The newest picture of a camera when it is newer than the one the screen already has."""
    try:
        data = path.read_bytes()
        view, _ = live.unpack(data)
    except (OSError, ValueError, struct.error):
        return None
    return (view["at"], data) if view["at"] > max(after, time.time() - OLD_S) else None


@router.get("/api/live/pictures")
def pictures(request: Request, c: G, cameras: str, rate: float = 2.0, smooth: bool = False) -> StreamingResponse:
    """All cameras of one screen over a single connection: a phone may keep only six open.

    Each part is: 4 bytes length, 16 bytes camera id, then the packed picture with its boxes. A part
    without anything says that this camera sends no picture at the moment. A slow line gets fewer
    pictures, never old ones.

    `smooth`: phones and recordings send more pictures than are looked at. Then every picture comes
    alone, marked `raw`, and what was seen follows without a picture. Both carry their time, so the
    screen can put them together a moment later."""
    c.need("evidence.view", "camera.manage")
    keys = [key_of(k) for k in cameras.split(",") if k][:32]
    return StreamingResponse(_stream(request, c, keys, 1 / min(max(rate, 0.2), 15), smooth), media_type="application/octet-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


async def _stream(request: Request, c: Call, keys: list[str], gap: float, smooth: bool = False) -> AsyncIterator[bytes]:
    folder, rings = c.s.quick("live"), c.s.quick("ring")
    sent = dict.fromkeys(keys, 0.0)  # the time of the last picture of each camera
    raw = dict.fromkeys(keys, 0.0)
    due = dict.fromkeys(keys, 0.0)
    told: dict[str, float] = {}
    checked = time.monotonic()
    while not c.box.hub.closed:
        now = time.monotonic()
        if now - checked > 60:
            checked = now
            if not await still_in(c):
                return
        for key in keys:
            if now < due[key]:
                continue
            live.want(folder, key)
            if smooth and (own := newest_in(rings / key)) and own[0] > time.time() - 3:
                if own[0] > raw[key]:
                    raw[key], due[key] = own[0], now + gap
                    told.pop(key, None)
                    try:
                        yield _part(key, live.pack({"at": own[0], "raw": True}, own[1].read_bytes()))
                    except OSError:
                        continue
                if view := live.seen(folder / f"{key}.now", max(sent[key], time.time() - OLD_S)):
                    sent[key] = view["at"]
                    yield _part(key, live.pack(view, b""))
                continue
            new = _newer(folder / f"{key}.now", sent[key])
            if new:
                sent[key], due[key] = new[0], now + gap
                told.pop(key, None)
                yield _part(key, new[1])
            elif time.time() - max(sent[key], raw[key]) > OLD_S and now - told.get(key, -1e9) > 5:
                told[key] = now
                yield _part(key, b"")  # also keeps the connection alive
        if await request.is_disconnected():
            return
        await asyncio.sleep(0.03 if smooth else 0.06)


def _part(key: str, data: bytes) -> bytes:
    import uuid

    return struct.pack(">I", 16 + len(data)) + uuid.UUID(key).bytes + data


async def still_in(c: Call) -> bool:
    """An open screen is closed when its person was signed out or may not see it any more."""
    try:
        person = await asyncio.to_thread(c.db.call, "me", c.token)
    except RuleError:
        return False
    return c.can.issubset(person.get("can") or ())


@router.get("/api/live")
def changes_live(c: C) -> StreamingResponse:
    async def lines() -> AsyncIterator[str]:
        checked = time.monotonic()
        async for line in c.box.hub.stream(c.may("evidence.view")):
            yield line
            if time.monotonic() - checked > 60:
                checked = time.monotonic()
                if not await still_in(c):
                    return

    return StreamingResponse(lines(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.get("/api/camera/{key}/picture")
def picture(c: G, key: str) -> Response:
    """One picture of this moment, for drawing on it."""
    c.need("evidence.view", "camera.manage")
    folder, key = c.s.quick("live"), key_of(key)
    live.want(folder, key)
    for _ in range(25):
        if new := _newer(folder / f"{key}.now", 0):
            return Response(live.unpack(new[1])[1], media_type="image/jpeg", headers={"Cache-Control": "no-store"})
        time.sleep(0.1)
    raise Problem("WI004", "The camera sends no picture right now.", status=503)


# --- adding and changing ----------------------------------------------------------------------------------------------


def _address(text: str) -> str:
    """rtsp:// is what cameras and recorders speak; camera programs for phones often speak http://."""
    parts = urlsplit(text)
    if parts.scheme not in ("rtsp", "http", "https") or not parts.hostname:
        raise ValueError("only addresses of cameras")
    return text


Address = Annotated[str, StringConstraints(strip_whitespace=True, max_length=600), AfterValidator(_address)]


class NewCamera(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    main_url: Address
    sub_url: Address | None = None
    channel: Annotated[int, Field(ge=1, le=256)] | None = None
    is_gate: bool = False
    read_tags: bool = False
    enabled: bool = True


class ChangedCamera(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    main_url: str | None = None
    sub_url: str | None = None
    is_gate: bool = False
    read_tags: bool = False
    enabled: bool = True


def split_login(s: Settings, url: str) -> str:
    """People paste addresses with the password inside. It goes into the settings file; the database and
    the screens only ever see the address."""
    parts = urlsplit(url)
    if "@" not in parts.netloc:
        return url
    host = parts.netloc.rpartition("@")[2]
    known = s.logins | {parts.hostname or "": (unquote(parts.username or ""), SecretStr(unquote(parts.password or "")))}
    remember({"logins": json.dumps({k: [u, p.get_secret_value()] for k, (u, p) in known.items()})})
    s.logins = known
    return urlunsplit(parts._replace(netloc=host))


def _add(tx: Tx, c: Call, values: Row) -> Row:
    from ..vision.dahua import place_in

    row = tx.insert("camera", {**values, "kind": "dahua" if place_in(values["main_url"]) else "rtsp"}, "id, name")
    tx.call("change_note", c.token, "camera.manage", "thing_added", "camera", row["id"], {"what": "camera", "name": row["name"]}, {})
    return row


@router.post("/api/camera")
def camera_add(c: C, given: NewCamera) -> Answer:
    c.need("camera.manage")
    main = split_login(c.s, given.main_url)
    sub = split_login(c.s, given.sub_url or given.main_url)
    with c.db.tx() as tx:
        row = _add(tx, c, {**given.model_dump(), "main_url": main, "sub_url": sub})
    return Answer(_camera(c, str(row["id"])))


@router.put("/api/camera/{key}")
def camera_change(c: C, key: str, given: ChangedCamera) -> Answer:
    c.need("camera.manage")
    key = key_of(key)
    before = found(c.db.one("select * from wi.camera where id = %s", (key,)))
    values: Row = given.model_dump()
    for k in ("main_url", "sub_url"):
        if values[k] is None or values[k] == before[k]:
            values.pop(k)
        else:
            values[k] = split_login(c.s, _checked(values[k]))
    with c.db.tx() as tx:
        if diff := changes(before, values):
            tx.update("camera", key, {k: values[k] for k in diff})
            tx.call("change_note", c.token, "camera.manage", "thing_changed", "camera", key, {"what": "camera", "name": given.name, "fields": diff}, {})
    return Answer(_camera(c, key))


def _checked(url: str) -> str:
    try:
        return _address(url.strip())
    except ValueError:
        raise Problem("WI005", "Something is missing or wrong in what was entered.") from None


Spot = tuple[Share, Share]


class Shape(BaseModel):
    model_config = ConfigDict(extra="forbid")
    zone: Id
    shape: Annotated[list[Spot], Field(min_length=3, max_length=40)]


class GateLine(BaseModel):
    model_config = ConfigDict(extra="forbid")
    a: Spot
    b: Spot
    inside: Spot


Metres = Annotated[float, Field(ge=-1000, le=1000)]


class Drawing(BaseModel):
    model_config = ConfigDict(extra="forbid")
    zones: Annotated[list[Shape], Field(max_length=40)] = []
    gate_line: GateLine | None = None
    floor_points: Annotated[list[tuple[Share, Share, Metres, Metres]], Field(max_length=40)] | None = None


@router.put("/api/camera/{key}/drawing")
def drawing(c: C, key: str, given: Drawing) -> Answer:
    """What a person drew on the picture: the places, the line at the door, and points tied to the plan."""
    c.need("camera.manage")
    key = key_of(key)
    if given.floor_points:
        try:
            Floor(given.floor_points)
        except ValueError as e:
            raise Problem("WI005", str(e)) from None
    if given.gate_line and abs(given.gate_line.a[0] - given.gate_line.b[0]) + abs(given.gate_line.a[1] - given.gate_line.b[1]) < 0.02:
        raise Problem("WI005", "Draw the line all the way across the door.")
    with c.db.tx() as tx:
        before = found(tx.one("select * from wi.camera where id = %s for update", (key,)))
        old = {str(r["zone_id"]): r["shape"] for r in tx.all("select zone_id, shape from wi.camera_zone where camera_id = %s", (key,))}
        new = {str(z.zone): [list(p) for p in z.shape] for z in given.zones}
        values = {"gate_line": given.gate_line and given.gate_line.model_dump(mode="json"), "floor_points": [list(p) for p in given.floor_points] if given.floor_points else None}
        diff = changes(before, values)
        if diff:
            tx.update("camera", key, {k: values[k] for k in diff})
        if old != new:
            diff["zones"] = [list(old.values()), list(new.values())]
            tx.run("delete from wi.camera_zone where camera_id = %s", (key,))
            for zone, shape in new.items():
                tx.insert("camera_zone", {"camera_id": key, "zone_id": zone, "shape": shape}, "camera_id")
        if diff:
            tx.call("change_note", c.token, "camera.manage", "thing_changed", "camera", key, {"what": "camera", "name": before["name"], "fields": diff}, {})
    return Answer(_camera(c, key))


@router.post("/api/camera/{key}/view")
def view_is_right(c: C, key: str) -> Answer:
    """A person looked: this is the view the camera should have. From now on a turned camera is reported."""
    c.need("camera.manage")
    key = key_of(key)
    with c.db.tx() as tx:
        row = found(tx.one("update wi.camera set view_set_at = now() where id = %s returning name", (key,)))
        tx.call("change_note", c.token, "camera.manage", "thing_changed", "camera", key, {"what": "camera", "name": row["name"], "fields": {"view": [[0], [1]]}}, {})
    return Answer(_camera(c, key))


# --- finding the recorder ------------------------------------------------------------------------------------------------


@router.post("/api/cameras/find")
def find(c: C) -> Answer:
    """Looks around in the warehouse's own network. Takes about ten seconds."""
    from ..vision.discover import scan

    c.need("camera.manage")
    known = {urlsplit(r["main_url"]).hostname for r in c.db.all("select main_url from wi.camera")}
    return Answer([{"host": f.host, "dahua": f.dahua, "rtsp": f.rtsp, "onvif": f.onvif, "known": f.host in known} for f in scan()])


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    host: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9._-]{1,200}$")]
    user: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    password: SecretStr
    http_port: Annotated[int, Field(ge=1, le=65535)] = 80
    rtsp_port: Annotated[int, Field(ge=1, le=65535)] = 554


@router.post("/api/recorder")
def recorder(c: C, given: Login) -> Answer:
    """Signs in to a Dahua recorder, remembers the login, and lists its cameras."""
    from ..vision.dahua import Dahua

    c.need("camera.manage")
    box = Dahua(given.host, given.user, given.password.get_secret_value(), given.http_port, given.rtsp_port)
    try:
        channels = box.channels()
        about: dict[str, str] = {}
        clock = None
        try:
            about, clock = box.about(), box.clock()
        except (httpx.HTTPError, ValueError):
            pass
    except httpx.HTTPStatusError as e:
        raise Problem("WI005", "The recorder does not accept this user name or password." if e.response.status_code in (401, 403) else "The recorder does not answer at this address.") from None
    except (httpx.HTTPError, ValueError):
        raise Problem("WI005", "The recorder does not answer at this address.") from None
    finally:
        box.close()
    remember({"nvr_user": given.user, "nvr_password": given.password.get_secret_value(), "nvr_http_port": str(given.http_port)})
    c.s.nvr_user, c.s.nvr_password, c.s.nvr_http_port = given.user, given.password, given.http_port
    c.db.call("change_note", c.token, "camera.manage", "settings_changed", None, None, {"fields": {"recorder": [None, given.host]}}, {})
    used = {r["main_url"]: r["name"] for r in c.db.all("select main_url, name from wi.camera")}
    return Answer({
        "model": about.get("deviceType"), "clock": clock, "here": dt.datetime.now().astimezone(ZoneInfo(c.zone)).replace(tzinfo=None),
        "channels": [{"channel": n.number, "name": n.name, "main_url": box.live_url(n.number, False), "sub_url": box.live_url(n.number, True), "used_by": used.get(box.live_url(n.number, False))} for n in channels],
    })


class Chosen(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cameras: Annotated[list[NewCamera], Field(min_length=1, max_length=64)]


@router.post("/api/cameras")
def cameras_add(c: C, given: Chosen) -> Answer:
    """Takes over the chosen cameras of a recorder in one go."""
    c.need("camera.manage")
    with c.db.tx() as tx:
        rows = [_add(tx, c, {**x.model_dump(), "main_url": x.main_url, "sub_url": x.sub_url or x.main_url}) for x in given.cameras if "@" not in x.main_url]
    return Answer(rows)


class Try(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: Address


@router.post("/api/cameras/try")
def try_address(c: C, given: Try) -> Answer:
    """Does a picture come from this address?"""
    from ..vision.stream import size_of

    c.need("camera.manage")
    size = size_of(given.url, c.s)
    if size is None:
        raise Problem("WI005", "No picture came from this address.")
    return Answer({"width": size[0], "height": size[1], "fps": round(size[2], 1)})


@router.get("/api/blind")
def blind(c: C, days: Annotated[int, Query(ge=1, le=90)] = 7) -> Answer:
    """How long each camera was not watching. "Nothing was seen" is only worth something when somebody looked."""
    c.need("evidence.view", "camera.manage")
    end = dt.datetime.now(dt.UTC)
    return Answer(reports.blind(c.db, end - dt.timedelta(days=days), end))
