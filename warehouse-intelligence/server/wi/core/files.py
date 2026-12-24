"""Files that several programs read and write at the same time."""

from __future__ import annotations

import os
import threading
import time
from pathlib import Path

WAITS = (0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2)


def put(path: Path, data: bytes, brief: bool = False) -> None:
    """Writes a file in one step, so that nobody ever reads half of it. `brief`: it is deleted again within
    minutes, so Windows may keep it in memory instead of wearing out the disk (Linux has /dev/shm for this)."""
    part = path.with_name(f"{path.name}.{threading.get_ident():x}.part")
    how = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_BINARY", 0) | (getattr(os, "O_SHORT_LIVED", 0) if brief else 0)
    with os.fdopen(os.open(part, how, 0o600), "wb") as f:
        f.write(data)
    swap(part, path)


def swap(part: Path, path: Path) -> None:
    """Puts the finished file in place of the old one. Windows refuses while somebody is reading the old
    one: a moment later they are done."""
    for wait in WAITS:
        try:
            part.replace(path)
            return
        except PermissionError:
            time.sleep(wait)
    part.replace(path)


def memory_bytes() -> int:
    """How much memory this computer has."""
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (AttributeError, ValueError, OSError):  # Windows
        import ctypes

        class Status(ctypes.Structure):
            _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong), *((n, ctypes.c_ulonglong) for n in ("total", "free", "page", "page_free", "virtual", "virtual_free", "more"))]

        s = Status(length=ctypes.sizeof(Status))
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s))  # type: ignore[attr-defined]
        return int(s.total)
