"""`wi demo`: a complete warehouse on this computer, with its own database, own folder and own addresses.

It never touches the settings, the database or the files of a real installation."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import os
import shutil
import subprocess
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from ..config import Settings, settings
from ..db import Database
from .world import PINS, afternoon_zone, build, folder_of

log = logging.getLogger("wi.demo")


@contextmanager
def private_postgres(home: Path) -> Iterator[str]:
    """A small database server of its own, reachable only through a socket in this folder."""
    tools = [p for p in sorted(Path("/usr/lib/postgresql").glob("*/bin"), key=lambda p: p.parts[-2], reverse=True) if (p / "initdb").exists()]
    found = tools[0] if tools else (Path(p).parent if (p := shutil.which("initdb")) else None)
    if found is None:
        raise SystemExit("The demo needs the PostgreSQL server programs (on Ubuntu: apt install postgresql).")
    run_as = ["runuser", "-u", "postgres", "--"] if os.geteuid() == 0 else []
    if run_as:
        # The database server refuses to run as root, and its user may not be allowed into the demo's folder.
        # The rights of folders that are not ours stay as they are; the server gets a place it can reach.
        home = Path("/var/tmp") / f"wi-demo-{hashlib.sha256(str(home).encode()).hexdigest()[:10]}"
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    if run_as:
        shutil.chown(home, "postgres")
    data = home / "data"
    if not (data / "PG_VERSION").exists():
        subprocess.run([*run_as, found / "initdb", "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C.UTF-8"], check=True, capture_output=True, cwd="/")
    options = f"-c listen_addresses='' -c unix_socket_directories={home} -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=120"
    subprocess.run([*run_as, found / "pg_ctl", "-D", data, "-m", "immediate", "stop"], capture_output=True, check=False, cwd="/")
    subprocess.run([*run_as, found / "pg_ctl", "-D", data, "-w", "-o", options, "-l", home / "log", "start"], check=True, capture_output=True, cwd="/")
    try:
        yield str(home)
    finally:
        subprocess.run([*run_as, found / "pg_ctl", "-D", data, "-m", "fast", "stop"], capture_output=True, check=False, cwd="/")


def address(socket: str, database: str, user: str = "postgres") -> str:
    return f"postgresql://{user}@/{database}?host={socket}"


def prepared(socket: str, name: str = "demo") -> None:
    """A new, empty warehouse database."""
    import psycopg

    from ..db.migrate import migrate

    with psycopg.connect(address(socket, "postgres"), autocommit=True) as db:
        db.execute(f'drop database if exists "{name}" with (force)')  # type: ignore[arg-type]
        db.execute(f'create database "{name}"')  # type: ignore[arg-type]
    migrate(address(socket, name), log=lambda _: None)
    with psycopg.connect(address(socket, "postgres"), autocommit=True) as db:
        db.execute("alter role wi_app login")
        db.execute("alter role wi_worker login")


def demo_settings(socket: str, home: Path, host: str, port: int, name: str = "demo") -> Settings:
    real = settings()
    return Settings(_env_file=None, admin_db=address(socket, name), app_db=address(socket, name, "wi_app"), worker_db=address(socket, name, "wi_worker"), data=home / "data", models=real.models, web=real.web,  # type: ignore[call-arg]
                    memory=None, host=host, port=port, outside_port=0, public_url=f"http://{host}:{port}", clip_days=3650, demo=PINS)


def fill(socket: str, s: Settings, days: int, seed: int = 5) -> dict[str, Any]:
    """Builds the invented month. Takes a minute or two."""
    from fastapi.testclient import TestClient

    from ..api import create_app
    from ..learning.models import register_factory
    from .phone import Phone

    prepared(socket)
    for old in ("documents", "evidence", "demo", "frames", "live", "models"):
        shutil.rmtree(s.data / old, ignore_errors=True)
    started = time.monotonic()
    for noisy in ("httpx", "httpx2", "wi.api", "wi.live"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    dbs = [Database(url, max_size=6).open() for url in (s.admin_db, s.app_db, s.worker_db)]
    try:
        register_factory(dbs[0], s)
        with TestClient(create_app(s), base_url=f"http://127.0.0.1:{s.port}") as client:
            w = build(dbs[0], dbs[1], dbs[2], s, lambda token: Phone(client, token), days, seed)
        about = {"day": w.today.isoformat(), "zone": w.site["timezone"], "days": days, "seed": seed, "built": round(time.monotonic() - started, 1)}
    finally:
        for db in dbs:
            db.close()
    log.info("invented %d days in %.0f s", days, time.monotonic() - started)
    return about


def show(folder: Path | None, host: str, port: int, days: int, films: Path | None, stop: threading.Event, run_web: Callable[[Settings, threading.Event], int]) -> int:
    from ..jobs.worker import Worker

    home = folder_of(folder)
    home.mkdir(parents=True, exist_ok=True)
    with private_postgres(home / "postgres") as socket:
        s = demo_settings(socket, home, host, port)
        note = home / "demo.json"
        known = json.loads(note.read_text()) if note.exists() else {}
        now = dt.datetime.now(dt.UTC)
        if known.get("days") != days or not _still_today(known, now):
            log.info("Inventing %d days of warehouse life. This takes a minute or two.", days)
            note.unlink(missing_ok=True)
            note.write_text(json.dumps(fill(socket, s, days)))
        db = Database(s.worker_db, max_size=8).open()
        worker = Worker(db, s)
        worker.start()
        eyes: Any
        if films:
            from .stage import Stage

            eyes = Stage(db, s, films)
        else:
            from .pretend import Pretend

            eyes = Pretend(db, s)
        eyes.start()
        print(f"\nDemo warehouse, everything in it is invented:  http://{host}:{port}\nPINs: " + ", ".join(f"{n} {p}" for n, p in PINS.items()) + "\nStop with Ctrl-C.\n", flush=True)
        try:
            return run_web(s, stop)
        finally:
            eyes.stop()
            worker.stop()
            db.close()


def _still_today(known: dict[str, Any], now: dt.datetime) -> bool:
    from zoneinfo import ZoneInfo

    if not known:
        return False
    here = now.astimezone(ZoneInfo(known["zone"]))
    return here.date().isoformat() == known["day"] and here.hour >= 14


__all__ = ["afternoon_zone", "fill", "private_postgres", "show"]
