"""A phone or this computer's own camera as a camera of the warehouse, and recordings played as one.

The page `/cam` takes the pictures and sends them here. Which phone may do so is decided by a key that
the owner hands over once, as a QR code. The key opens this one camera and nothing else: whoever finds
the phone at the door can neither see the stock nor sign in with it."""

from __future__ import annotations

import hashlib
import hmac
import io
import re
import secrets
import shutil
import time
import uuid
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Form, Request, UploadFile
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel, ConfigDict
from starlette.concurrency import run_in_threadpool

from ..db import Row
from ..vision import now as live
from ..vision.album import Album
from .base import Answer, C, Call, Problem, box_of, found, key_of
from .cameras import GateLine, _camera
from .do import Text

router = APIRouter()
LARGEST_PICTURE = 3_000_000
SOONEST_S = 0.03  # a picture that comes earlier than this after the last one is not needed
# Left is the street, right is the godown. The owner can swap or move it on the live picture.
ACROSS = {"a": [0.5, 0.0], "b": [0.5, 1.0], "inside": [0.85, 0.5]}


def new_key() -> tuple[str, bytes]:
    key = secrets.token_urlsafe(24)
    return key, hashlib.sha256(key.encode()).digest()


class Own(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    is_gate: bool = True
    gate_line: GateLine | None = None


def _add(c: Call, values: Row) -> str:
    line = values.pop("gate_line") or (ACROSS if values["is_gate"] else None)
    with c.db.tx() as tx:
        row = tx.insert("camera", {**values, "gate_line": line}, "id, name")
        tx.call("change_note", c.token, "camera.manage", "thing_added", "camera", row["id"], {"what": "camera", "name": row["name"]}, {})
    return str(row["id"])


@router.post("/api/camera/device")
def device_add(c: C, given: Own) -> Answer:
    """A new camera whose pictures come from a browser. The key is shown once and kept only as a hash."""
    c.need("camera.manage")
    key, kept = new_key()
    camera = _add(c, {**given.model_dump(mode="json"), "kind": "device", "main_url": "device", "sub_url": "device", "key_hash": kept})
    return Answer({"camera": _camera(c, camera), "key": key})


@router.post("/api/camera/{camera}/key")
def device_key(c: C, camera: str) -> Answer:
    """Another phone (or this computer again) takes over this camera. The old key ends here."""
    c.need("camera.manage")
    camera = key_of(camera)
    key, kept = new_key()
    with c.db.tx() as tx:
        row = found(tx.one("update wi.camera set key_hash = %s where id = %s and kind = 'device' returning name", (kept, camera)))
        tx.call("change_note", c.token, "camera.manage", "thing_changed", "camera", camera, {"what": "camera", "name": row["name"], "fields": {"key": [[0], [1]]}}, {})
    c.box.eyes.pop(camera, None)
    return Answer({"key": key, **invitation(c.s.phone_address(), camera, key)})


def invitation(address: str, camera: str, key: str) -> Row:
    """What the phone has to open. Without a safe address (https) no browser lets a page use the camera."""
    if not address.startswith("https://"):
        return {"url": None, "qr": None}
    url = f"{address.rstrip('/')}/cam#{camera}.{key}"
    return {"url": url, "qr": squares(url)}


def squares(text: str) -> list[str]:
    """A QR code as rows of 0 and 1, for the screen to draw."""
    from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel

    code = QRCode(None, QRErrorCorrectLevel.M)
    code.addData(text)
    code.make()
    n = code.getModuleCount()
    return ["".join("1" if code.isDark(y, x) else "0" for x in range(n)) for y in range(n)]


# --- what the phone at the door does ----------------------------------------------------------------------------


def _eye(request: Request, camera: str) -> Row:
    """The camera whose key this phone holds."""
    box, camera = box_of(request), key_of(camera)
    known = box.eyes.get(camera)
    if known is None or time.monotonic() - known["looked"] > 5:
        row = box.db.one("select c.name, c.key_hash, c.enabled, c.gate_line, s.name as site from wi.camera c cross join wi.site s where c.id = %s and c.kind = 'device'", (camera,))
        if row is None:
            raise Problem("WI003", "This was not found.")
        known = {**(known or {"last": 0.0}), **row, "looked": time.monotonic(), "album": known["album"] if known else Album(box.s.quick("ring") / camera, box.s)}
        box.eyes[camera] = known
    given = hashlib.sha256(request.headers.get("x-key", "").encode()).digest()
    if not hmac.compare_digest(given, bytes(known["key_hash"])):
        raise Problem("WI001", "Another phone is this camera now.")
    return known


@router.get("/api/eye/{camera}")
def eye(request: Request, camera: str) -> Answer:
    e = _eye(request, camera)
    return Answer({k: e[k] for k in ("name", "site", "enabled", "gate_line")})


@router.post("/api/eye/{camera}")
async def picture_in(request: Request, camera: str) -> Response:
    """One picture. The answer tells which time it was filed under and what was seen last, so the phone
    can draw the boxes itself without asking again."""
    data = bytearray()
    async for piece in request.stream():
        data += piece
        if len(data) > LARGEST_PICTURE:
            raise Problem("WI005", "This file is too large.", status=413)
    age = request.headers.get("x-age", "0")
    at = time.time() - min(int(age) if age.isdigit() else 0, 5000) / 1000
    return await run_in_threadpool(_take, request, camera, bytes(data), at)


def _take(request: Request, camera: str, data: bytes, at: float) -> Answer:
    e, s = _eye(request, camera), box_of(request).s
    if not e["enabled"]:
        raise Problem("WI004", "This camera is switched off.")
    try:
        with Image.open(io.BytesIO(data), formats=("JPEG",)) as picture:  # reads only the first lines of the file
            width, height = picture.size
    except (OSError, ValueError, Image.DecompressionBombError):
        raise Problem("WI005", "This picture cannot be read.") from None
    if not (160 <= width <= 4096 and 120 <= height <= 4096):
        raise Problem("WI005", "This picture cannot be read.")
    if at > e["last"] + SOONEST_S:
        e["last"] = at
        e["album"].add(data, at)
    live.want(s.quick("live"), camera)
    return Answer({"at": round(at * 1000) / 1000, "seen": live.seen(s.quick("live") / f"{camera}.now", time.time() - 5)})


# --- a recording, played as if it happened now ----------------------------------------------------------------------


@router.post("/api/camera/film")
def film_add(c: C, file: UploadFile, name: Annotated[str, Form(min_length=1, max_length=120)], is_gate: Annotated[bool, Form()] = True) -> Answer:
    """A clip saved from the recorder or a phone. It is played again and again like a live camera."""
    from ..vision.stream import about

    c.need("camera.manage")
    ending = re.sub(r"[^a-z0-9.]", "", Path(file.filename or "").suffix.lower())[:6] or ".mp4"
    path = c.s.folder("films") / f"{uuid.uuid4()}{ending}"
    with path.open("wb") as f:
        shutil.copyfileobj(file.file, f, 1 << 20)
    try:
        if about(str(path), c.s) is None:
            raise Problem("WI005", "This film cannot be opened.")
        where = path.relative_to(c.s.data).as_posix()
        camera = _add(c, {"name": name.strip(), "is_gate": is_gate, "gate_line": None, "kind": "file", "main_url": where, "sub_url": where})
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return Answer({"camera": _camera(c, camera)})
