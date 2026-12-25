"""`wi start`: the whole system in one window, on an ordinary computer with Windows, Mac or Linux.

It is the real system, not a show: its own records in its own folder, and nothing in it is invented. What
a warehouse computer gets from its installer is done here by one program: it starts the database, makes
the lock that phones need, measures the computer once and keeps the three programs running. The records can
later move to a warehouse computer with `wi backup` and `wi restore`."""

from __future__ import annotations

import contextlib
import datetime as dt
import ipaddress
import os
import platform
import secrets
import signal
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from dotenv import dotenv_values

from .config import Settings, remember
from .db.server import WINDOWS, Server

PROGRAMS = {"serve": "the screens", "watch": "the cameras", "work": "matching and learning"}
PORTS, SAFE_PORTS = (8080, 8088, 8090, 8181, 8282), (8443, 8444, 8543, 9443)
ROLES = {"admin_db": "postgres", "app_db": "wi_app", "worker_db": "wi_worker"}
OLD_LOG = 5_000_000  # bytes


def say(text: str = "") -> None:
    print(text, flush=True)


# --- where everything lies ----------------------------------------------------------------------------------


def home_of(folder: Path | None = None) -> Path:
    if folder:
        return folder.expanduser().resolve()
    if WINDOWS:
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
        if not str(base).isascii():  # PostgreSQL on Windows stumbles over other letters in a path
            base = Path(os.environ.get("PROGRAMDATA") or "C:/ProgramData")
        return base / "WarehouseIntelligence"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "WarehouseIntelligence"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "warehouse-intelligence"


class Alone:
    """Two windows must never work on the same records."""

    def __init__(self, file: Path):
        self.file = file.open("a+b")

    def take(self) -> bool:
        try:
            if WINDOWS:
                import msvcrt

                self.file.seek(0)
                msvcrt.locking(self.file.fileno(), msvcrt.LK_NBLCK, 1)  # type: ignore[attr-defined]
            else:
                import fcntl

                fcntl.flock(self.file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return False
        return True

    def let_go(self) -> None:
        self.file.close()


def usable(port: int, host: str = "127.0.0.1") -> bool:
    with socket.socket() as s:
        if WINDOWS:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)  # type: ignore[attr-defined]
        else:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((host, port))
        except OSError:
            return False
        return True


def pick(wanted: Sequence[int], host: str = "127.0.0.1") -> int:
    if port := next((p for p in wanted if p and usable(p, host)), 0):
        return port
    with socket.socket() as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


# --- the lock for phones ----------------------------------------------------------------------------------------


def certificate(file: Path, addresses: Sequence[str], now: dt.datetime | None = None) -> bool:
    """A browser lets a page use the camera only over a locked line (https). This computer makes its own lock.
    Nobody has vouched for it, so the phone asks once whether to go on. Returns True when a new one was made."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

    now = now or dt.datetime.now(dt.UTC)
    before: list[str] = []
    with contextlib.suppress(OSError, ValueError, x509.ExtensionNotFound):
        old = x509.load_pem_x509_certificate(file.read_bytes())
        before = [str(a) for a in old.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.IPAddress)]
        if old.not_valid_after_utc > now + dt.timedelta(days=30) and set(addresses) <= set(before):
            return False
    known = list(dict.fromkeys([*addresses, "127.0.0.1", *before]))[:20]
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Warehouse Intelligence on this computer")])
    host = socket.gethostname().split(".")[0]
    names = [x509.DNSName(n) for n in ("localhost", host, f"{host}.local") if n and n.isascii() and all(c.isalnum() or c in "-." for c in n)]
    made = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - dt.timedelta(days=1)).not_valid_after(now + dt.timedelta(days=800))  # phones refuse longer ones
            .add_extension(x509.SubjectAlternativeName([*names, *(x509.IPAddress(ipaddress.ip_address(a)) for a in known)]), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .sign(key, hashes.SHA256()))
    with os.fdopen(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
        f.write(key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()) + made.public_bytes(Encoding.PEM))
    return True


# --- one of the three programs ---------------------------------------------------------------------------------------


class Program:
    """Starts it, and starts it again whenever it ends: after a change of the settings at once, after a
    mistake a little later each time."""

    def __init__(self, name: str, home: Path, file: Path):
        self.name, self.home, self.file = name, home, file
        self.child: subprocess.Popen[bytes] | None = None
        self.began = self.again = 0.0
        self.bad = 0

    @property
    def log(self) -> Path:
        return self.home / "logs" / f"{self.name}.log"

    def last_words(self, lines: int = 8) -> list[str]:
        with contextlib.suppress(OSError):
            return self.log.read_text(encoding="utf-8", errors="replace").strip().split("\n")[-lines:]
        return ["(nothing)"]

    def run(self) -> None:
        self.log.parent.mkdir(exist_ok=True)
        with contextlib.suppress(OSError):
            if self.log.stat().st_size > OLD_LOG:
                self.log.replace(self.log.with_suffix(".old.log"))
        env = os.environ | {"WI_ENV_FILE": str(self.file), "WI_STOP_WITH": "stdin", "WI_CACHE": str(self.home / "cache"), "PYTHONUNBUFFERED": "1", "PYTHONUTF8": "1"}
        with self.log.open("ab") as out:
            # It ends when the other end of its input closes: also when this window is gone from one moment to the next.
            self.child = subprocess.Popen([sys.executable, "-P", "-m", "wi", self.name], stdin=subprocess.PIPE, stdout=out, stderr=out, cwd=self.home, env=env)
        self.began = time.monotonic()

    def look(self) -> None:
        if self.child is None:
            if time.monotonic() >= self.again:
                self.run()
            return
        code = self.child.poll()
        if code is None:
            if time.monotonic() - self.began > 60:
                self.bad = 0
            return
        self.child = None
        if code != 0:
            self.bad += 1
            wait = min(60, 2**self.bad)
            self.again = time.monotonic() + wait
            say(f"The program for {PROGRAMS[self.name]} stopped by itself and starts again in {wait} seconds. What it said is in {self.log}")

    def end(self) -> None:
        if self.child and self.child.stdin:
            with contextlib.suppress(OSError):
                self.child.stdin.close()

    def wait(self, seconds: float) -> None:
        if self.child is None:
            return
        try:
            self.child.wait(seconds)
        except subprocess.TimeoutExpired:
            self.child.kill()
            self.child.wait(5)


# --- Windows and Mac have their own ways ---------------------------------------------------------------------------------


def when_the_window_closes(stop: threading.Event, done: threading.Event) -> Any:
    """Somebody who closes the black window ends everything in order. Windows gives five seconds for it."""
    if not WINDOWS:
        return None
    import ctypes

    @ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_ulong)  # type: ignore[attr-defined, untyped-decorator]
    def told(kind: int) -> int:
        stop.set()
        if kind >= 2:  # the window closes, somebody signs out, the computer shuts down
            done.wait(4.8)
        return 1

    ctypes.windll.kernel32.SetConsoleCtrlHandler(told, True)  # type: ignore[attr-defined]
    return told  # must live as long as the program


def stay_awake() -> Callable[[], None]:
    """A computer that is asleep sees nothing."""
    if WINDOWS:
        import ctypes

        ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        with contextlib.suppress(OSError):
            return subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())]).terminate
    return lambda: None


# --- the start itself ---------------------------------------------------------------------------------------------------------


def settle(home: Path, database: Server, wanted: int | None) -> Settings:
    """Writes the settings file. What the owner changed in it stays."""
    from .vision.discover import own_addresses

    file = home / "wi.env"
    os.environ["WI_ENV_FILE"] = str(file)
    have = {k: v or "" for k, v in dotenv_values(file).items()} if file.exists() else {}
    values: dict[str, str] = {}
    for key, role in ROLES.items():
        kept = home / f".{role}"
        if role != "postgres" and not kept.exists():
            with os.fdopen(os.open(kept, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
                f.write(secrets.token_urlsafe(24))
        values[key] = database.address("warehouse", role, None if role == "postgres" else kept.read_text(encoding="utf-8"))
    port = pick([wanted or 0, int(have.get("WI_PORT") or 0), *PORTS])
    safe = pick([int(have.get("WI_SAFE_PORT") or 0), *SAFE_PORTS], "0.0.0.0")
    certificate(home / "lock.pem", own_addresses())
    values |= {"laptop": "true", "data": str(home / "data"), "host": "127.0.0.1", "port": str(port), "public_url": f"http://localhost:{port}", "safe_port": str(safe), "cert": str(home / "lock.pem")}
    values |= {"ring_minutes": have.get("WI_RING_MINUTES") or "3", "memory": _in_memory(home)}
    remember(values)
    return Settings(_env_file=file)  # type: ignore[call-arg]


def _in_memory(home: Path) -> str:
    """Pictures of the last minutes wear out a disk. Linux has a folder that lies in memory."""
    if not Path("/dev/shm").is_dir():
        return ""
    import hashlib

    return f"/dev/shm/warehouse-intelligence-{hashlib.sha256(str(home).encode()).hexdigest()[:8]}"


def this_computer() -> str:
    return f"{platform.system()} {platform.machine()} {platform.processor() or '-'} {os.cpu_count()}"


def start(folder: Path | None = None, port: int | None = None, browser: bool = True, stop: threading.Event | None = None) -> int:
    import logging

    from .cli import EMBED, EMBED_SHA256, prepare
    from .doctor import fetch, measure

    logging.getLogger("wi").setLevel(logging.WARNING)
    home = home_of(folder)
    stop, done = stop or threading.Event(), threading.Event()
    if threading.current_thread() is threading.main_thread():
        for s in (signal.SIGINT, signal.SIGTERM):
            signal.signal(s, lambda *_: stop.set())
    _told = when_the_window_closes(stop, done)
    say("\nWarehouse Intelligence\n")
    try:
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        alone = Alone(home / "in-use")
    except OSError as e:
        say(f"This folder cannot be used: {home}\n{e.strerror}")
        return 1
    if not alone.take():
        address = (dotenv_values(home / "wi.env") if (home / "wi.env").exists() else {}).get("WI_PUBLIC_URL")
        say(f"It is already running in another window. Open {address or 'http://localhost:8080'}")
        if browser and address:
            webbrowser.open(address)
        return 0
    awake: Callable[[], None] = lambda: None  # noqa: E731
    database, programs = Server(home / "database"), []
    try:
        say(f"1/4  Records        {home}")
        database.start()
        s = settle(home, database, port)
        prepare(s)
        say("2/4  Picture model  " + ("ready" if (s.data / "embed" / "model.onnx").exists() else "88 MB, only this first time"))
        fetch(EMBED, s.data / "embed" / "model.onnx", EMBED_SHA256, say=lambda t: say(f"                    {t}"))
        if stop.is_set():
            return 0
        if dotenv_values(home / "wi.env").get("WI_MEASURED") != this_computer():
            say("3/4  Speed          measuring this computer, about 20 seconds")
            if measure(s, say=lambda t: say(f"                    {t}"), short=True) == 0:
                remember({"measured": this_computer()})
        else:
            say("3/4  Speed          known")
        say("4/4  Programs       starting")
        awake = stay_awake()
        programs = [Program(name, home, home / "wi.env") for name in PROGRAMS]
        for p in programs:
            p.run()
        if not _answers(s, programs, stop):
            say(f"\nThe screens did not come up. These are the last words, from {programs[0].log}:\n")
            say("\n".join(f"    {line}" for line in programs[0].last_words()))
            return 1
        _welcome(s)
        if browser:
            webbrowser.open(s.public_url)
        while not stop.wait(0.5):
            for p in programs:
                p.look()
        return 0
    except KeyboardInterrupt:
        return 0
    except (RuntimeError, ValueError, OSError) as e:
        say(f"\nIt could not start: {e}")
        return 1
    finally:
        say("\nStopping. The records are safe.")
        awake()
        for p in programs:
            p.end()
        end = time.monotonic() + (3.5 if WINDOWS else 15)
        for p in programs:
            p.wait(max(0.5, end - time.monotonic()))
        database.stop()
        alone.let_go()
        done.set()


def _answers(s: Settings, programs: list[Program], stop: threading.Event) -> bool:
    import httpx

    end = time.monotonic() + 90
    while time.monotonic() < end and not stop.wait(0.3):
        with contextlib.suppress(httpx.HTTPError):
            if httpx.get(f"http://127.0.0.1:{s.port}/api/door", timeout=3).status_code == 200:
                return True
        for p in programs:
            p.look()
    return stop.is_set()


def _welcome(s: Settings) -> None:
    say(f"\n  READY      {s.public_url}\n")
    if address := s.phone_address():
        say(f"  Phones     {address}   (same Wi-Fi)\n"
            "             The phone says it does not know this computer. That is right: press Advanced, then Proceed.")
        if WINDOWS:
            say("             If Windows asks about the firewall, tick both boxes and press Allow.")
    say("\n  Leave this window open. To stop, close it or press Ctrl-C.\n")
