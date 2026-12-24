"""`wi`: every program of the system behind one command.

    wi serve      the web server for phones and screens
    wi watch      the cameras
    wi work       matching, messages, bills, learning
    wi migrate    prepares or updates the database
    wi backup     a copy of the records in one file        wi restore FILE
    wi doctor     is everything in place?                  wi bench   how fast is this computer?
    wi fetch      gets the one large model that is not in the repository
    wi new-pin    for an owner who forgot the PIN
    wi demo       a warehouse with invented records, to look around"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import logging
import os
import signal
import socket
import subprocess
import sys
import threading
from collections.abc import Callable
from pathlib import Path
from urllib.parse import unquote, urlsplit

from .config import Settings, settings, settings_file

log = logging.getLogger("wi")
KEEP_BACKUPS = 14
LOOK_EVERY = 4.0  # seconds between looks at the settings file
# DINOv2-small by Meta (Apache-2.0) as an ONNX file, always this exact one.
EMBED = "https://huggingface.co/onnx-community/dinov2-small/resolve/8b1f705a3a7f6f062f6bdd21986c1583d3ef105d/onnx/model.onnx"
EMBED_SHA256 = "f22797eabf810a75e41de68d378541ebea372122b25c4ce3ef25ff618250c20a"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wi", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")
    for name, work in COMMANDS.items():
        p = sub.add_parser(name, help=(work.__doc__ or "").strip().split("\n")[0])
        if name == "restore":
            p.add_argument("file", type=Path)
        if name == "backup":
            p.add_argument("folder", type=Path, nargs="?")
        if name == "new-pin":
            p.add_argument("name")
        if name == "demo":
            p.add_argument("--port", type=int, default=8080)
            p.add_argument("--host", default="127.0.0.1")
            p.add_argument("--days", type=int, default=30, help="days of invented history")
            p.add_argument("--films", type=Path, help="folder with one folder of films per camera; they then run as live cameras")
            p.add_argument("--folder", type=Path, help="keep the demo here and use it again next time")
    given = parser.parse_args(argv)
    logging.basicConfig(level=os.environ.get("WI_LOG", "INFO"), format="%(levelname)s %(name)s: %(message)s", stream=sys.stderr)
    for noisy in ("httpx", "httpx2", "httpcore", "rapidocr", "RapidOCR", "openvino", "psycopg.pool"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    return COMMANDS[given.command](given) or 0


# --- a program that runs until it is told to stop ----------------------------------------------------------


def until_stopped() -> threading.Event:
    """Set by the service manager, by Ctrl-C, or when the settings file changed: the service manager then
    starts the program again with the new settings."""
    stop = threading.Event()
    for s in (signal.SIGTERM, signal.SIGINT):
        signal.signal(s, lambda *_: stop.set())
    file = settings_file()
    before = _stamp(file)

    def look() -> None:
        while not stop.wait(LOOK_EVERY):
            if _stamp(file) != before:
                log.info("the settings changed: starting again")
                stop.set()

    threading.Thread(target=look, name="settings", daemon=True).start()
    return stop


def _stamp(file: Path) -> tuple[int, int] | None:
    try:
        s = file.stat()
    except OSError:
        return None
    return s.st_mtime_ns, s.st_size


def serve(_: argparse.Namespace) -> int:
    """The web server for phones and screens."""
    stop = until_stopped()
    return run_web(settings(), stop)


def run_web(s: Settings, stop: threading.Event) -> int:
    import uvicorn

    from .api import create_app

    server = uvicorn.Server(uvicorn.Config(create_app(s), log_level="warning", proxy_headers=True, forwarded_allow_ips="127.0.0.1", server_header=False, date_header=False, timeout_graceful_shutdown=3, timeout_keep_alive=30))
    doors = [_door(s.host, s.port)]
    if s.outside_port:
        # Only a program on this computer that adds the encryption passes messages on to this door.
        doors.append(_door("127.0.0.1", s.outside_port))

    def watch() -> None:
        stop.wait()
        server.should_exit = True

    server.install_signal_handlers = lambda: None  # type: ignore[attr-defined]
    server.capture_signals = _nothing  # type: ignore[assignment, method-assign]
    threading.Thread(target=watch, daemon=True).start()
    log.info("open %s", s.public_url if s.host != "127.0.0.1" else f"http://127.0.0.1:{s.port}")
    server.run(sockets=doors)
    stop.set()
    return 0


class _nothing:
    """uvicorn would take the signals for itself; here one place decides when a program ends."""

    def __enter__(self) -> None: ...

    def __exit__(self, *_: object) -> None: ...


def _door(host: str, port: int) -> socket.socket:
    s = socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((host, port))
    return s


def watch(_: argparse.Namespace) -> int:
    """The cameras."""
    from .db import Database
    from .vision.service import Vision

    s, stop = settings(), until_stopped()
    db = Database(s.worker_db, max_size=10).open()
    vision = Vision(db, s)
    vision.start()
    log.info("watching %d cameras", len(vision.running))
    stop.wait()
    vision.stop()
    db.close()
    return 0


def work(_: argparse.Namespace) -> int:
    """Matching, messages, bills and learning."""
    from .jobs.worker import run

    run(settings(), until_stopped())
    return 0


def learn(_: argparse.Namespace) -> int:
    """One night of learning to see this warehouse's cartons. The worker starts it by itself."""
    from .db import Database
    from .learning.eyes import EyeLearner

    s = settings()
    db = Database(s.worker_db, max_size=2).open()
    try:
        with db.pool.connection() as c:
            # Two nights at once would only disturb each other.
            if not c.execute("select pg_try_advisory_lock(7413002) as mine").fetchone()["mine"]:  # type: ignore[index]
                return 0
            step = EyeLearner(db, s).check()
        log.info("learning: %s", step or "nothing to do")
    finally:
        db.close()
    return 0


# --- the database ------------------------------------------------------------------------------------------------


def prepare(s: Settings) -> None:
    """Creates the database when it is missing, applies what is new, and lists the shipped models."""
    import psycopg
    from psycopg import sql

    from .db import Database
    from .db.migrate import migrate, set_role_password
    from .learning.models import register_factory

    name = urlsplit(s.admin_db).path.lstrip("/")
    try:
        psycopg.connect(s.admin_db, connect_timeout=10).close()
    except psycopg.OperationalError as e:
        if "does not exist" not in str(e):
            raise
        with psycopg.connect(s.admin_db.replace(f"/{name}", "/postgres", 1), autocommit=True) as db:
            db.execute(sql.SQL("create database {} encoding 'UTF8' template template0").format(sql.Identifier(name)))
        log.info("created the database %s", name)
    migrate(s.admin_db, log=log.info)
    for role, url in (("wi_app", s.app_db), ("wi_worker", s.worker_db)):
        if password := urlsplit(url).password:
            set_role_password(s.admin_db, role, unquote(password))
        else:
            with psycopg.connect(s.admin_db, autocommit=True) as db:
                db.execute(sql.SQL("alter role {} login").format(sql.Identifier(role)))
    db = Database(s.admin_db, max_size=2).open()
    try:
        register_factory(db, s)
    finally:
        db.close()


def migrate(_: argparse.Namespace) -> int:
    """Prepares or updates the database."""
    prepare(settings())
    log.info("the database is up to date")
    return 0


def backup(given: argparse.Namespace) -> int:
    """A copy of all records in one file. Clips and pictures are not in it."""
    s = settings()
    folder = given.folder or s.folder("backups")
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / f"records-{dt.datetime.now():%Y-%m-%d-%H%M}.dump"
    part = file.with_suffix(".part")
    subprocess.run([_tool("pg_dump"), "--format=custom", "--compress=6", "--no-owner", f"--file={part}", s.admin_db], check=True)
    # A copy nobody can read is no copy.
    subprocess.run([_tool("pg_restore"), "--list", part], check=True, stdout=subprocess.DEVNULL)
    part.chmod(0o600)
    part.replace(file)
    for old in sorted(folder.glob("records-*.dump"))[:-KEEP_BACKUPS]:
        old.unlink()
    import psycopg

    with psycopg.connect(s.admin_db, autocommit=True) as db:
        db.execute("insert into wi.bookmark (name, at) values ('backup', extract(epoch from now())::bigint) on conflict (name) do update set at = excluded.at")
    log.info("%s, %.1f MB", file, file.stat().st_size / 1e6)
    return 0


def restore(given: argparse.Namespace) -> int:
    """Puts a copy back into an empty database."""
    import psycopg

    s = settings()
    prepare(s)  # also makes the database and the roles that the copy gives rights to
    with psycopg.connect(s.admin_db, autocommit=True) as db:
        if db.execute("select exists (select 1 from wi.site)").fetchone()[0]:  # type: ignore[index]
            log.error("This database already holds a warehouse. Restore into an empty one, so that nothing is overwritten.")
            return 1
        db.execute("drop schema wi, wi_meta cascade")
    subprocess.run([_tool("pg_restore"), "--no-owner", "--exit-on-error", f"--dbname={s.admin_db}", given.file], check=True)
    prepare(s)
    with psycopg.connect(s.admin_db) as db:
        broken = db.execute("select wi.event_chain_broken_at()").fetchone()[0]  # type: ignore[index]
    log.info("put back. %s", "Every record is as it was written." if broken is None else f"The book was changed from record {broken} on!")
    return 0 if broken is None else 1


def _tool(name: str) -> str:
    """The newest installed one: an older pg_dump refuses to read a newer server."""
    import shutil

    found = sorted(Path("/usr/lib/postgresql").glob(f"*/bin/{name}"), key=lambda p: int(p.parts[-3]) if p.parts[-3].isdigit() else 0)
    path = str(found[-1]) if found else shutil.which(name)
    if not path:
        raise SystemExit(f"{name} is not installed")
    return path


def new_pin(given: argparse.Namespace) -> int:
    """For somebody who forgot the PIN. Only works on the warehouse computer itself."""
    import getpass

    import psycopg

    pin = getpass.getpass("New PIN: ") if sys.stdin.isatty() else sys.stdin.readline().strip()
    with psycopg.connect(settings().admin_db) as db:
        rows = db.execute("select id, name, role from wi.person where lower(name) = lower(%s) and active", (given.name,)).fetchall()
        if len(rows) != 1:
            log.error("There is %s person called %s.", "more than one" if rows else "no", given.name)
            return 1
        try:
            db.execute("update wi.person set pin_hash = wi._pin_hash(%s, role) where id = %s", (pin, rows[0][0]))
        except psycopg.Error as e:
            log.error(e.diag.message_primary)
            return 1
        db.execute("update wi.session set revoked_at = now() where person_id = %s and revoked_at is null", (rows[0][0],))
        db.execute("delete from wi.login_attempt where person_id = %s", (rows[0][0],))
        db.execute("select wi._event('pin_reset', null, 'person', %s)", (rows[0][0],))
    log.info("%s can sign in with the new PIN. All their phones were signed out.", rows[0][1])
    return 0


# --- is everything in place? -----------------------------------------------------------------------------------------


def doctor(_: argparse.Namespace) -> int:
    """Checks this computer and says what is missing."""
    from .doctor import check

    return check(settings())


def bench(_: argparse.Namespace) -> int:
    """Measures how fast this computer looks at pictures and stores the best way."""
    from .doctor import measure

    return measure(settings())


def fetch(_: argparse.Namespace) -> int:
    """Gets the one large model that is not in the repository (88 MB, once)."""
    from .doctor import fetch as get

    get(EMBED, settings().models / "embed" / "model.onnx", EMBED_SHA256)
    log.info("the comparison model is in place")
    return 0


def keys(_: argparse.Namespace) -> int:
    """A new pair of keys for notices on phones, as lines for the settings file."""
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

    key = ec.generate_private_key(ec.SECP256R1())
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
    print(f"WI_PUSH_PRIVATE_KEY='{b64(key.private_numbers().private_value.to_bytes(32, 'big'))}'")
    print(f"WI_PUSH_PUBLIC_KEY='{b64(key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint))}'")
    return 0


def demo(given: argparse.Namespace) -> int:
    """A warehouse with invented records, to look around. It touches nothing else."""
    from .demo.show import show

    stop = until_stopped()
    return show(given.folder, given.host, given.port, given.days, given.films, stop, run_web)


COMMANDS: dict[str, Callable[[argparse.Namespace], int]] = {
    "serve": serve, "watch": watch, "work": work, "learn": learn, "migrate": migrate, "backup": backup, "restore": restore, "doctor": doctor, "bench": bench, "fetch": fetch, "keys": keys, "new-pin": new_pin, "demo": demo,
}

