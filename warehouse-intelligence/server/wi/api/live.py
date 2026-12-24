"""Tells open screens at once when something changed, and where people are walking.

One thread listens to the database. A screen hears only *that* something changed ("a movement", "a
case") and then asks for it itself, so nobody is ever sent more than they may see."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
from collections.abc import AsyncIterator
from typing import Any

import psycopg

from ..config import Settings

log = logging.getLogger("wi.live")

BEAT_S = 15.0  # an empty line, so that phones and proxies keep the connection
FLOOR_S = 0.25


class Screen:
    """One open screen."""

    def __init__(self, floor: bool):
        self.floor = floor
        self.kinds: set[str] = set()
        self.plan: str | None = None
        self.news = asyncio.Event()

    def tell(self, kinds: set[str]) -> None:
        self.kinds |= kinds
        self.news.set()

    def show(self, plan: str) -> None:
        self.plan = plan
        self.news.set()


class Hub:
    def __init__(self, url: str, s: Settings):
        self.url, self.s = url, s
        self.screens: set[Screen] = set()
        self._stop = threading.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._tasks: set[asyncio.Task[None]] = set()
        self.closed = False

    # --- life ---------------------------------------------------------------------------------------------

    def open(self) -> None:
        self._loop = asyncio.get_running_loop()
        threading.Thread(target=self._listen, name="live", daemon=True).start()
        task = asyncio.create_task(self._watch_floor())
        self._tasks.add(task)

    def close(self) -> None:
        self.closed = True
        self._stop.set()
        for task in self._tasks:
            task.cancel()
        for screen in self.screens:
            screen.news.set()

    # --- from the database --------------------------------------------------------------------------------------

    def _listen(self) -> None:
        while not self._stop.is_set():
            try:
                with psycopg.connect(self.url, autocommit=True) as c:
                    c.execute("listen wi_live")
                    self._say({"again"})  # whatever happened while the line was cut
                    while not self._stop.is_set():
                        for n in c.notifies(timeout=1.0, stop_after=1):
                            self._say({_kind(n.payload)})
            except psycopg.Error as e:
                if self._stop.is_set():
                    return
                log.warning("the line to the database was cut: %s", e)
                self._stop.wait(2)

    def _say(self, kinds: set[str]) -> None:
        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._tell, kinds)

    def _tell(self, kinds: set[str]) -> None:
        for screen in self.screens:
            screen.tell(kinds)

    # --- from the cameras -----------------------------------------------------------------------------------------

    async def _watch_floor(self) -> None:
        path, last = self.s.quick("live") / "floor.json", 0
        while not self._stop.is_set():
            await asyncio.sleep(FLOOR_S)
            watching = [x for x in self.screens if x.floor]
            if not watching:
                last = 0
                continue
            try:
                at = path.stat().st_mtime_ns
                if at == last:
                    continue
                last, text = at, path.read_text()
            except OSError:
                continue
            for screen in watching:
                screen.show(text)

    # --- to a screen ------------------------------------------------------------------------------------------------

    async def stream(self, floor: bool) -> AsyncIterator[str]:
        screen = Screen(floor)
        self.screens.add(screen)
        try:
            yield "retry: 2000\nevent: hello\ndata: {}\n\n"
            while not self.closed:
                try:
                    await asyncio.wait_for(screen.news.wait(), BEAT_S)
                except TimeoutError:
                    yield ": still here\n\n"
                    continue
                screen.news.clear()
                if screen.plan is not None:
                    plan, screen.plan = screen.plan, None
                    yield f"event: floor\ndata: {plan}\n\n"
                if screen.kinds:
                    # Ten events of one delivery are one message.
                    await asyncio.sleep(0.15)
                    kinds, screen.kinds = sorted(screen.kinds), set()
                    yield f"event: change\ndata: {json.dumps(kinds)}\n\n"
        finally:
            self.screens.discard(screen)


def _kind(payload: str) -> str:
    try:
        data: Any = json.loads(payload)
        return str(data["kind"])
    except (ValueError, KeyError, TypeError):
        return "again"
