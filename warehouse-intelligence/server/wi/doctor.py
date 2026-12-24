"""`wi doctor`: what works, what is missing, and what to do about it. `wi bench`: the fastest way for this computer."""

from __future__ import annotations

import hashlib
import shutil
import subprocess
import time
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .config import Settings, hide_login, remember, settings_file

GOOD, LOOK, BAD = "ok", "look", "missing"
# Whatever changes stock, answers a question or signs somebody in. The camera programs must not be able to call it.
CLOSED = ("receiving_verify", "dispatch_authorise", "dispatch_close", "stock_opening", "stock_damage", "stock_return", "stock_reverse", "count_enter", "count_decide", "carton_label", "carton_open", "carton_take",
          "invoice_confirm", "payment_record", "question_answer", "question_answer_by_phone", "movement_review", "sign_in", "person_save", "case_close")


@dataclass(frozen=True)
class Found:
    mark: str
    what: str
    say: str


def look(s: Settings) -> Iterator[Found]:
    for part in (_files, _database, _models, _space, _clock, _cameras, _programs, _outside):
        try:
            yield from part(s)
        except Exception as e:
            yield Found(BAD, (part.__doc__ or part.__name__).strip(), hide_login(f"{type(e).__name__}: {e}".split("\n")[0]))


def check(s: Settings, say: Callable[[str], None] = print) -> int:
    found = list(look(s))
    wide = max(len(f.what) for f in found)
    for f in found:
        say(f"{ {GOOD: '  ok   ', LOOK: '  look ', BAD: '  FIX  '}[f.mark]} {f.what:<{wide}}  {f.say}")
    bad = sum(f.mark == BAD for f in found)
    say("\nEverything needed is in place." if not bad else f"\n{bad} thing{'s' if bad > 1 else ''} to fix.")
    return 1 if bad else 0


def _files(s: Settings) -> Iterator[Found]:
    """Programs and files"""
    file = settings_file()
    if not file.exists():
        yield Found(LOOK, "Settings", f"{file} does not exist: the built-in settings are used")
    elif file.stat().st_mode & 0o077:
        yield Found(BAD, "Settings", f"other users of this computer can read {file}. Run: chmod 600 {file}")
    else:
        yield Found(GOOD, "Settings", str(file))
    found = shutil.which(s.ffmpeg)
    yield Found(GOOD, "Video program", found) if found else Found(BAD, "Video program", "ffmpeg is not installed. Run: sudo apt install ffmpeg")
    page = s.web / "index.html"
    yield Found(GOOD, "Screens", str(s.web)) if page.exists() else Found(BAD, "Screens", f"{page} is missing. Build them once in the folder web/")


def _database(s: Settings) -> Iterator[Found]:
    """Database"""
    import psycopg

    from .db.migrate import FOLDER

    with psycopg.connect(s.admin_db, connect_timeout=8) as db:
        one: Callable[..., Any] = lambda sql, *a: db.execute(sql, a).fetchone()[0]  # type: ignore[index]  # noqa: E731
        if not one("select to_regclass('wi.site') is not null"):
            yield Found(BAD, "Database", "it is empty. Run: wi migrate")
            return
        done = {r[0] for r in db.execute("select name from wi_meta.migration").fetchall()}
        waiting = [f.name for f in sorted(FOLDER.glob("*.sql")) if f.name not in done]
        yield Found(BAD, "Database", f"{len(waiting)} update(s) not applied. Run: wi migrate") if waiting else Found(GOOD, "Database", f"{one('select count(*) from wi.event'):,} records in the book")
        site = db.execute("select name from wi.site").fetchone()
        yield Found(GOOD, "Warehouse", site[0]) if site else Found(LOOK, "Warehouse", "not set up yet. Open the app and enter the setup code")
        broken = one("select wi.event_chain_broken_at()")
        yield Found(GOOD, "Record seal", "no record was changed after it was written") if broken is None else Found(BAD, "Record seal", f"the book was changed from record {broken} on")
        able = one("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'wi' and p.proname = any(%s) and has_function_privilege('wi_worker', p.oid, 'execute')", list(CLOSED))
        yield Found(GOOD, "Stock is protected", "the camera programs cannot change it") if not able else Found(BAD, "Stock is protected", f"the camera programs may call {able} function(s) that only a person may use")
    for name, url in (("Web server", s.app_db), ("Camera programs", s.worker_db)):
        try:
            psycopg.connect(url, connect_timeout=8).close()
        except psycopg.OperationalError as e:
            yield Found(BAD, name, "cannot open the database: " + hide_login(str(e).strip().split("\n")[-1]))


def _models(s: Settings) -> Iterator[Found]:
    """Models"""
    from .learning.models import FACTORY, file_of

    needed = [(task, file_of(s.models / name, task)) for task, name in FACTORY.items()] + [("embed", s.models / "embed" / "model.onnx")]
    names = {"detector": "Finds people and cartons", "carry": "Sees who carries", "embed": "Compares pictures"}
    for task, file in needed:
        if not file.exists():
            yield Found(BAD, names[task], f"{file} is missing. Run the installer again, or: wi fetch")
        else:
            yield Found(GOOD, names[task], f"{file.stat().st_size / 1e6:.1f} MB")


def _space(s: Settings) -> Iterator[Found]:
    """Space"""
    probe = s.folder("tmp") / "doctor"
    probe.write_bytes(b"x")
    probe.unlink()
    disk = shutil.disk_usage(s.data)
    free = disk.free / 1e9
    yield Found(GOOD if free > 20 else LOOK if free > 5 else BAD, "Disk", f"{free:.0f} GB of {disk.total / 1e9:.0f} GB free in {s.data}")
    if s.memory:
        kind = subprocess.run(["stat", "-f", "-c", "%T", s.quick("ring")], capture_output=True, text=True, check=False).stdout.strip()
        room = s.ring_room() / 1e9
        yield Found(GOOD, "Last minutes", f"in memory, up to {room:.1f} GB") if kind in ("tmpfs", "ramfs") else Found(LOOK, "Last minutes", f"{s.memory} is on a disk ({kind}): full-quality video would wear out an SSD")


def _clock(_: Settings) -> Iterator[Found]:
    """Clock"""
    if not shutil.which("timedatectl"):
        return
    said = subprocess.run(["timedatectl", "show", "-p", "NTPSynchronized", "--value"], capture_output=True, text=True, check=False).stdout.strip()
    if said:
        yield Found(GOOD, "Clock", "set by the internet") if said == "yes" else Found(LOOK, "Clock", "not checked against the internet. Clips are found by time. Run: sudo timedatectl set-ntp true")


def _cameras(s: Settings) -> Iterator[Found]:
    """Cameras"""
    from .db import Database
    from .vision.stream import size_of

    db = Database(s.app_db, max_size=1).open()
    try:
        rows = db.all("select name, main_url, sub_url, is_gate, gate_line is not null as line, exists (select 1 from wi.camera_zone z where z.camera_id = c.id) as zones from wi.camera c where enabled order by name")
    finally:
        db.close()
    if not rows:
        yield Found(LOOK, "Cameras", "none yet. Add them in the app under Cameras")
        return

    def try_one(r: dict[str, Any]) -> Found:
        full, light = size_of(r["main_url"], s), size_of(r["sub_url"], s)
        what = f"Camera {r['name']}"
        if not full or not light:
            return Found(BAD, what, f"no picture on the {'main' if not full else 'light'} stream. Check its address, the network and the login")
        size = f"{full[0]}×{full[1]}, light {light[0]}×{light[1]} at {light[2]:.0f} pictures a second"
        if not r["zones"]:
            return Found(LOOK, what, f"{size}. No place is drawn in its picture yet")
        if r["is_gate"] and not r["line"]:
            return Found(LOOK, what, f"{size}. The gate line is not drawn: it cannot tell in from out")
        return Found(GOOD, what, size)

    with ThreadPoolExecutor(8) as pool:
        yield from pool.map(try_one, rows)


def _programs(s: Settings) -> Iterator[Found]:
    """Programs"""
    from .db import Database

    db = Database(s.app_db, max_size=1).open()
    try:
        marks = {r["name"]: r["at"] for r in db.all("select name, at from wi.bookmark where name in ('worker', 'cameras', 'backup')")}
        cameras = db.value("select count(*) from wi.camera where enabled")
    finally:
        db.close()
    now = time.time()
    for name, what, unit in (("worker", "Background work", "warehouse-work"), ("cameras", "Watching", "warehouse-watch")):
        if name == "cameras" and not cameras:
            continue
        age = now - marks.get(name, 0)
        yield Found(GOOD, what, "running") if age < 120 else Found(LOOK, what, f"not running. Look with: journalctl -u {unit} -n 50")
    if marks.get("backup"):
        days = (now - marks["backup"]) / 86400
        yield Found(GOOD if days < 2 else LOOK, "Backup", f"{days:.0f} days old" if days >= 1 else "from today")
    else:
        yield Found(LOOK, "Backup", "none yet. Run: wi backup")


def _outside(s: Settings) -> Iterator[Found]:
    """Messages"""
    if s.wa_token.get_secret_value():
        missing = [n for n, v in (("the phone number id", s.wa_phone_id), ("the app secret", s.wa_app_secret.get_secret_value()), ("the verify token", s.wa_verify_token.get_secret_value()), ("the outside port", s.outside_port)) if not v]
        yield Found(BAD, "WhatsApp", "not complete: " + ", ".join(missing)) if missing else Found(GOOD, "WhatsApp", f"messages come in on port {s.outside_port}")
    else:
        yield Found(LOOK, "WhatsApp", "off. Bills can be photographed or shared into the app")
    yield Found(GOOD, "Notices on phones", "on") if s.push_public_key else Found(LOOK, "Notices on phones", "off. Run: wi keys, and add the two lines to the settings")
    yield Found(GOOD, "Cloud reader", f"{s.cloud_model}, at most {s.cloud_monthly_limit} calls a month") if s.anthropic_api_key.get_secret_value() else Found(GOOD, "Cloud reader", "off: bills are read on this computer only")


# --- how fast? -------------------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Way:
    backend: str
    device: str
    threads: int
    detectors: int


@dataclass(frozen=True)
class Speed:
    way: Way
    rate: float  # pictures a second, all detectors together
    wait: float  # seconds for one picture


def ways(cores: int, graphics: bool) -> list[Way]:
    """One core stays free for the video, the database and the phones."""
    out = [Way("openvino", "CPU", t, n) for t, n in ((1, 1), (2, 1), (1, 2), (3, 1), (1, 3), (4, 1), (2, 2), (2, 3), (3, 2)) if t * n <= max(1, cores - 1)]
    out += [Way("onnxruntime", "CPU", max(1, min(4, cores - 1)), 1)]
    if graphics:
        out += [Way("openvino", "GPU", 1, 1), Way("openvino", "GPU", 1, 2)]
    return out


def time_it(s: Settings, way: Way, seconds: float = 2.5) -> Speed:
    from .vision.detector import Detector

    d = Detector(s.models / "detector", way.threads, way.backend, way.device, way.detectors)
    picture = np.random.default_rng(0).integers(0, 255, (396, 704, 3), np.uint8)
    d(picture)
    end = time.perf_counter() + seconds

    def go(_: int) -> list[float]:
        took = []
        while time.perf_counter() < end or not took:
            t = time.perf_counter()
            d(picture)
            took.append(time.perf_counter() - t)
        return took

    start = time.perf_counter()
    with ThreadPoolExecutor(way.detectors) as pool:
        took = [x for part in pool.map(go, range(way.detectors)) for x in part]
    return Speed(way, len(took) / (time.perf_counter() - start), float(np.median(took)))


def best(speeds: Sequence[Speed]) -> Speed:
    """The most pictures a second. Among nearly equal ones the one that answers sooner."""
    top = max(x.rate for x in speeds)
    return min((x for x in speeds if x.rate >= 0.93 * top), key=lambda x: x.wait)


def measure(s: Settings, say: Callable[[str], None] = print, keep: bool = True) -> int:
    import os

    graphics = False
    try:
        import openvino as ov

        graphics = "GPU" in {d.split(".")[0] for d in ov.Core().available_devices}
    except ImportError:
        pass
    speeds = []
    for way in ways(os.cpu_count() or 2, graphics):
        try:
            speeds.append(time_it(s, way))
        except Exception as e:
            say(f"{way.backend:<12} {way.device:<4} does not work here: {str(e).splitlines()[0][:80]}")
            continue
        x = speeds[-1]
        say(f"{way.backend:<12} {way.device:<4} {way.detectors} × {way.threads} threads   {x.rate:5.1f} pictures a second   {x.wait * 1000:4.0f} ms each")
    if not speeds:
        say("Nothing works. Is the model there? Run: wi doctor")
        return 1
    won = best(speeds)
    say(f"\nBest: {won.way.backend} on {won.way.device}, {won.way.detectors} × {won.way.threads} threads.")
    many = won.rate * 0.75 / s.watch_fps
    say(f"People can be followed in about {many:.0f} camera{'s' if many >= 1.5 else ''} at the same time with {s.watch_fps:.0f} looks a second. Cameras without movement cost almost nothing." if many >= 1
        else "This computer is slow for this work: people will be looked at less often than planned.")
    if keep:
        remember({"backend": won.way.backend, "device": won.way.device, "threads": str(won.way.threads), "detectors": str(won.way.detectors)})
        say(f"Stored in {settings_file()}.")
    return 0


# --- the one large model that is not in the repository ------------------------------------------------------------------


def fetch(url: str, target: Path, sha256: str, say: Callable[[str], None] = print) -> Path:
    """Downloads a file once and keeps it only when it is exactly the expected one."""
    import httpx

    if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == sha256:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_suffix(".part")
    digest, size, told = hashlib.sha256(), 0, 0.0
    with httpx.stream("GET", url, follow_redirects=True, timeout=60) as answer, part.open("wb") as f:
        answer.raise_for_status()
        for piece in answer.iter_bytes(1 << 20):
            f.write(piece)
            digest.update(piece)
            size += len(piece)
            if time.monotonic() - told > 5:
                told = time.monotonic()
                say(f"{size / 1e6:.0f} MB")
    if digest.hexdigest() != sha256:
        part.unlink()
        raise ValueError(f"{target.name} is not the expected file. Nothing was installed.")
    part.replace(target)
    return target
