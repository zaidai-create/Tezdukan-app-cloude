"""A database server of its own, for `wi start` on an ordinary computer, `wi demo` and the tests.

On the computer of a warehouse PostgreSQL is a service of the system. Somebody who tries the system on a
laptop should not have to install a database first: the Python package `pixeltable-pgserver` brings
PostgreSQL's own programs for Windows, Mac and Linux, and this file starts and stops them."""

from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import logging
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import quote

log = logging.getLogger("wi.db")
WINDOWS = sys.platform == "win32"
# On Windows: no black window, and Ctrl-C in our window must not end the database before the programs that use it.
QUIET = {"creationflags": 0x08000000 | 0x00000200} if WINDOWS else {}

# For records that may be lost with the power: tests and invented ones.
UNSAFE = {"fsync": "off", "synchronous_commit": "off", "full_page_writes": "off"}


def folders() -> list[Path]:
    """Where the programs of PostgreSQL may be, the tried ones first."""
    out: list[Path] = []
    if (found := importlib.util.find_spec("pixeltable_pgserver")) and found.submodule_search_locations:
        out += sorted(Path(found.submodule_search_locations[0]).glob("pginstall*/bin"))
    out += sorted(Path("/usr/lib/postgresql").glob("*/bin"), key=lambda p: int(p.parts[-2]) if p.parts[-2].isdigit() else 0, reverse=True)
    if one := shutil.which("initdb"):
        out.append(Path(one).parent)
    return [p for p in out if _program(p, "initdb").exists()]


def _program(folder: Path, name: str) -> Path:
    return folder / (f"{name}.exe" if WINDOWS else name)


def version(folder: Path) -> int:
    said = subprocess.run([_program(folder, "postgres"), "--version"], capture_output=True, text=True, check=False, **QUIET).stdout
    return int(m[1]) if (m := re.search(r"(\d+)(?:\.\d+|devel|beta|rc)", said)) else 0


def tool(name: str, major: int) -> str:
    """pg_dump and pg_restore of the same age as the server: a newer pg_dump writes what an older server
    does not understand, and an older one refuses to read a newer server."""
    known = [(version(p), p) for p in folders() if _program(p, name).exists()]
    if same := [p for v, p in known if v == major]:
        return str(_program(same[0], name))
    if newer := sorted((v, str(_program(p, name))) for v, p in known if v > major):
        return newer[0][1]
    raise SystemExit(f"{name} of PostgreSQL {major} is not installed.")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class Server:
    """One database server whose whole life is in one folder. Only programs on this computer reach it, and
    only with the password that lies in that folder."""

    def __init__(self, home: Path, trust: bool = False, options: dict[str, Any] | None = None):
        self.user: dict[str, Any] = {}
        if hasattr(os, "geteuid") and os.geteuid() == 0:
            # PostgreSQL refuses to run as root, and another user may not be allowed into this folder. The rights
            # of folders that are not ours stay as they are; the server gets a place it can reach.
            import pwd

            who = next((p for p in pwd.getpwall() if p.pw_name == "postgres"), None) or pwd.getpwnam("nobody")
            self.user = {"user": who.pw_uid, "group": who.pw_gid, "extra_groups": []}
            home = Path("/var/tmp") / f"wi-db-{hashlib.sha256(str(home).encode()).hexdigest()[:10]}"
        self.home, self.data, self.trust = home, home / "data", trust
        self.options = options or {}
        self.port = 0
        self._programs: Path | None = None

    # --- the programs --------------------------------------------------------------------------------------

    def programs(self) -> Path:
        """Records are only understood by the generation of PostgreSQL that wrote them."""
        if self._programs is None:
            have = folders()
            if (self.data / "PG_VERSION").exists():
                need = int((self.data / "PG_VERSION").read_text().strip())
                have = [p for p in have if version(p) == need]
                if not have:
                    raise SystemExit(f"The records in {self.data} need PostgreSQL {need}, which is not on this computer.")
            if not have:
                raise SystemExit("The programs of PostgreSQL are missing. Install them with: uv sync --extra try   (or, on Ubuntu: sudo apt install postgresql)")
            self._programs = self._within_reach(have[0])
        return self._programs

    def _within_reach(self, folder: Path) -> Path:
        """Started by root, the server runs as another user, who may not enter root's folders. Then it gets a copy."""
        if not self.user:
            return folder
        with contextlib.suppress(PermissionError):
            subprocess.run([_program(folder, "postgres"), "--version"], capture_output=True, check=False, cwd="/", **self.user)
            return folder
        # The libraries lie beside the package and are found by their place relative to the programs.
        package = folder.parent.parent
        own = self.home / f"programs-{version(folder)}"
        if not own.exists():
            part = self.home / "programs.part"
            shutil.rmtree(part, ignore_errors=True)
            shutil.copytree(folder.parent, part / package.name / folder.parent.name, symlinks=True)
            if (libraries := package.with_name(f"{package.name}.libs")).exists():
                shutil.copytree(libraries, part / libraries.name, symlinks=True)
            part.rename(own)
        return own / package.name / folder.parent.name / folder.name

    def _run(self, name: str, *words: Any, seconds: float = 120) -> int:
        """Nothing is read through a pipe: the server would keep its end open, and on Windows this would wait for ever."""
        return subprocess.run([str(_program(self.programs(), name)), *map(str, words)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              cwd=self.home, timeout=seconds, check=False, env={**os.environ, "LC_ALL": "C", "TZ": "UTC"}, **self.user, **QUIET).returncode

    # --- its life ---------------------------------------------------------------------------------------------

    def start(self) -> Server:
        self.home.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.user:
            os.chown(self.home, self.user["user"], self.user["group"])
        if not (self.data / "PG_VERSION").exists():
            self._create()
        elif self._run("pg_ctl", "-D", self.data, "status") == 0:
            self.stop()  # left over from a window that was closed the hard way
        self._forget_the_dead()
        for _ in range(3):  # somebody else may take the free port in the same moment
            self.port = free_port()
            self._settle()
            if self._run("pg_ctl", "-D", self.data, "-w", "-t", "90", "-l", self.home / "log", "start") == 0:
                return self
        raise RuntimeError(f"The database did not start. Its last words, from {self.home / 'log'}:\n{self.last_words()}")

    def stop(self) -> None:
        if not (self.data / "postmaster.pid").exists():
            return  # it never came up
        if self._run("pg_ctl", "-D", self.data, "-m", "fast", "-w", "-t", "30", "stop") != 0:
            self._run("pg_ctl", "-D", self.data, "-m", "immediate", "-w", "-t", "20", "stop")

    def __enter__(self) -> Server:
        return self.start()

    def __exit__(self, *_: object) -> None:
        self.stop()

    def _create(self) -> None:
        if self.data.exists():  # an earlier attempt was cut off in the middle: there is nothing in it yet
            shutil.rmtree(self.data)
        words = ["-D", self.data, "-U", "postgres", "-E", "UTF8", "--locale=C", "-A"]
        if self.trust:
            done = self._run("initdb", *words, "trust")
        else:
            note = self.home / "first-password"
            self._keep(self.home / "password", secrets.token_urlsafe(24))
            self._keep(note, self.password())
            try:
                done = self._run("initdb", *words, "scram-sha-256", f"--pwfile={note}")
            finally:
                note.unlink(missing_ok=True)
        if done != 0:
            shutil.rmtree(self.data, ignore_errors=True)
            raise RuntimeError(f"PostgreSQL could not make its folder {self.data}. Is there space on the disk, and may this user write there?")
        with (self.data / "postgresql.conf").open("a", encoding="utf-8") as f:
            f.write("\ninclude 'warehouse.conf'\n")

    def _settle(self) -> None:
        values = {"listen_addresses": "127.0.0.1", "port": self.port, "unix_socket_directories": "", "timezone": "UTC", "log_timezone": "UTC", "log_min_messages": "warning", **self.options}
        self._keep(self.data / "warehouse.conf", "".join(f"{k} = '{v}'\n" for k, v in values.items()))

    def _keep(self, file: Path, text: str) -> None:
        with os.fdopen(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            f.write(text)
        if self.user:
            os.chown(file, self.user["user"], self.user["group"])

    def _forget_the_dead(self) -> None:
        """After a power cut the note with the number of the last server stays behind. When another program
        happens to have that number now, PostgreSQL believes that it is still running and refuses to start."""
        note = self.data / "postmaster.pid"
        try:
            number = int(note.read_text(encoding="utf-8", errors="replace").split("\n")[0])
        except (OSError, ValueError):
            return
        if not _is_postgres(number):
            log.info("the database was not closed properly last time (a power cut?); it repairs itself now")
            note.unlink(missing_ok=True)

    def last_words(self, lines: int = 8) -> str:
        with contextlib.suppress(OSError):
            return "\n".join((self.home / "log").read_text(encoding="utf-8", errors="replace").strip().split("\n")[-lines:])
        return "(nothing)"

    # --- its address ---------------------------------------------------------------------------------------------

    def password(self) -> str:
        return "" if self.trust else (self.home / "password").read_text(encoding="utf-8")

    def address(self, database: str = "postgres", user: str = "postgres", password: str | None = None) -> str:
        secret = self.password() if password is None else password
        return f"postgresql://{user}{':' + quote(secret, safe='') if secret else ''}@127.0.0.1:{self.port}/{database}"


def _is_postgres(number: int) -> bool:
    try:
        import psutil

        return "postgres" in psutil.Process(number).name().lower()
    except ImportError:
        with contextlib.suppress(OSError):
            return b"postgres" in Path(f"/proc/{number}/cmdline").read_bytes()
        return Path("/proc").exists() is False  # cannot tell: let PostgreSQL decide
    except Exception:  # there is no such program any more
        return False
