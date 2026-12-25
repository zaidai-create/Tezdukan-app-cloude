"""Runs the start file the way a user does, on Windows, Mac and Linux. Needs nothing but a plain Python.

    python tests/first_start.py

1. Start file on a computer that has nothing yet: everything is fetched, the page answers.
2. A pretend phone becomes a camera and plays a film; the system has to report the carton (visitor.py).
3. The window is closed hard, as people do. The second start has to find the records again."""

from __future__ import annotations

import contextlib
import json
import os
import signal
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOP = HERE.parents[1]
WINDOWS = os.name == "nt"
PORTS = (8080, 8088, 8090, 8181, 8282)
FIRST, AGAIN = 20 * 60, 4 * 60  # seconds


def home() -> Path:
    if WINDOWS:
        return Path(os.environ["LOCALAPPDATA"]) / "WarehouseIntelligence"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "WarehouseIntelligence"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "warehouse-intelligence"


class Window:
    """The start file in its own window; what it says is passed on."""

    def __init__(self) -> None:
        command = ["cmd", "/c", str(TOP / "START-WINDOWS.bat"), "--no-browser"] if WINDOWS else ["sh", str(TOP / "start.sh"), "--no-browser"]
        self.began = time.time()
        self.run = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=not WINDOWS)
        threading.Thread(target=self._listen, daemon=True).start()

    def _listen(self) -> None:
        assert self.run.stdout
        for line in self.run.stdout:
            print(f"  | {line.decode(errors='replace').rstrip()}", flush=True)

    def wait(self, patience: float) -> tuple[str, dict[str, object]]:
        while time.time() - self.began < patience:
            if self.run.poll() is not None:
                raise SystemExit(f"The start file ended by itself with {self.run.returncode}")
            for port in PORTS:
                try:
                    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{port}/api/door", timeout=3) as r:
                        return f"http://127.0.0.1:{port}", json.load(r)
                except (OSError, ValueError):
                    continue
            time.sleep(1)
        raise SystemExit(f"Nothing answered within {patience:.0f} seconds")

    def close(self) -> None:
        if WINDOWS:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(self.run.pid)], capture_output=True, check=False)
        else:
            with contextlib.suppress(ProcessLookupError):  # it ended by itself
                os.killpg(self.run.pid, signal.SIGKILL)
        self.run.wait(30)
        time.sleep(5)


def tell_logs() -> None:
    for log in sorted((home() / "logs").glob("*.log")):
        words = log.read_text(encoding="utf-8", errors="replace").strip().split("\n")
        print(f"--- {log.name}", *words[-40:], sep="\n", flush=True)


def main() -> int:
    try:
        return trial()
    except BaseException:
        tell_logs()
        raise


def trial() -> int:
    window = Window()
    try:
        address, door = window.wait(FIRST)
        print(f"First start: the page answered after {time.time() - window.began:.0f} s at {address}", flush=True)
        if door["ready"]:
            raise SystemExit("This computer already has a warehouse. Not touching it.")
        python = home() / "programs" / ("Scripts/python.exe" if WINDOWS else "bin/python")
        subprocess.run([str(python), "-X", "utf8", str(HERE / "visitor.py"), address], check=True, timeout=400)
    finally:
        window.close()
    window = Window()
    try:
        address, door = window.wait(AGAIN)
        print(f"Second start after closing the window hard: {time.time() - window.began:.0f} s", flush=True)
        if not door["ready"] or door["site"] != "Trial godown":
            raise SystemExit(f"The records are not there any more: {door}")
    finally:
        window.close()
    print("Good.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
