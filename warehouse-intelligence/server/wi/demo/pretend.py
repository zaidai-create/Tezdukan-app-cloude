"""Live pictures for a demo without cameras: the shipped films in a loop, and people walking on the plan."""

from __future__ import annotations

import json
import logging
import math
import random
import threading
import time
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from ..config import Settings
from ..db import Database
from ..vision.evidence import box_at
from ..vision.now import pack, wanted, write
from .pool import Film, Pool
from .world import CAMERAS, ZONES

log = logging.getLogger("wi.demo")
FPS = 5


@dataclass
class Walker:
    """Somebody who goes from place to place on the plan, now and then with a carton."""

    id: int
    x: float
    y: float
    to: tuple[float, float]
    zone: str
    carry: bool = False
    rest: float = 0.0


class Pretend:
    def __init__(self, db: Database, s: Settings):
        self.db, self.s = db, s
        self.pool = Pool.load(s)
        self._stop = threading.Event()
        self._threads: list[threading.Thread] = []
        self.dice = random.Random(11)
        self.films: dict[str, tuple[Film, list[bytes], int]] = {}

    def start(self) -> None:
        cameras = {r["name"]: str(r["id"]) for r in self.db.all("select id, name from wi.camera")}
        zones = {r["name"]: str(r["id"]) for r in self.db.all("select id, name from wi.zone")}
        films = [f for f in self.pool.films if (f.name, "clip") in self.pool.files]
        for i, name in enumerate(CAMERAS):
            if films and name in cameras:
                self.films[cameras[name]] = self._open(films[(i * 3) % len(films)])
        for work in (lambda: self._health(list(cameras.values())), self._pictures, lambda: self._plan(zones), self._wanted):
            t = threading.Thread(target=work, daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        for t in self._threads:
            t.join(3)

    def _open(self, film: Film) -> tuple[Film, list[bytes], int]:
        path = self.s.data / self.pool.files[film.name, "clip"][0]  # type: ignore[index]
        cap, pictures = cv2.VideoCapture(str(path)), []
        rate = cap.get(cv2.CAP_PROP_FPS) or 15
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        n = 0
        while True:
            ok, picture = cap.read()
            if not ok:
                break
            if int(n * FPS / rate) >= len(pictures):
                pictures.append(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 74])[1].tobytes())
            n += 1
        return film, pictures, width

    def _health(self, cameras: list[str]) -> None:
        """The screens show a camera as stopped when its program has not reported for a while."""
        while not self._stop.is_set():
            self.db.run("update wi.camera_health set checked_at = now() where camera_id = any(%s::uuid[])", (cameras,))
            self.db.run("insert into wi.bookmark (name, at) values ('cameras', extract(epoch from now())::bigint) on conflict (name) do update set at = excluded.at")
            self._stop.wait(20)

    def _wanted(self) -> None:
        while not self._stop.wait(2):
            try:
                self.pool.films_for_wanted(self.db, self.dice)
            except Exception:
                log.exception("no film for a wanted moment")

    def _pictures(self) -> None:
        folder, shown = self.s.quick("live"), dict.fromkeys(self.films, 0.0)
        start = time.time()
        while not self._stop.wait(1 / FPS):
            now = time.time()
            for camera, (film, pictures, width) in self.films.items():
                if not pictures or (now - shown[camera] < 2 and not wanted(folder, camera)):
                    continue
                shown[camera] = now
                i = int((now - start) * FPS) % len(pictures)
                t = i / FPS - film.lead
                people: list[dict[str, Any]] = []
                if film.track[0][0] - 0.3 <= t <= film.track[-1][0] + 0.3:
                    likely = float(np.interp(t, [q[0] for q in film.track], [q[5] for q in film.track]))
                    people = [{"id": 1, "box": [round(v, 4) for v in box_at(film.track, t)], "carry": round(likely, 2)}]
                write(folder / f"{camera}.now", pack({"at": round(now, 3), "people": people, "cartons": [], "size": [width, round(width * 9 / 16)]}, pictures[i]))

    def _plan(self, zones: dict[str, str]) -> None:
        middle = {name: (sum(x for x, _ in floor) / len(floor), sum(y for _, y in floor) / len(floor)) for name, (_, floor) in ZONES.items()}
        lane = 7.5  # people walk along the aisle, not through the racks
        people = [Walker(i + 1, *middle[z], middle[z], z) for i, z in enumerate(("Receiving", "Soap corner", "Dispatch"))]
        path: dict[int, list[tuple[float, float]]] = {p.id: [] for p in people}
        folder, last = self.s.quick("live"), time.time()
        while not self._stop.wait(0.35):
            now = time.time()
            for p in people:
                left = 1.15 * (now - last)
                if p.rest > 0:
                    p.rest -= now - last
                    continue
                while left > 0 and (path[p.id] or (p.x, p.y) != p.to):
                    tx, ty = path[p.id][0] if path[p.id] else p.to
                    far = math.hypot(tx - p.x, ty - p.y)
                    if far <= left:
                        p.x, p.y = tx, ty
                        left -= far
                        if path[p.id]:
                            path[p.id].pop(0)
                    else:
                        p.x += (tx - p.x) / far * left
                        p.y += (ty - p.y) / far * left
                        left = 0
                if (p.x, p.y) == p.to and not path[p.id]:
                    p.rest, p.carry = self.dice.uniform(2, 14), self.dice.random() < 0.45
                    p.zone = self.dice.choice([z for z in ZONES if z not in (p.zone, "Office")])
                    x, y = middle[p.zone]
                    p.to = x + self.dice.uniform(-1.2, 1.2), y + self.dice.uniform(-0.9, 0.9)
                    path[p.id] = [(lane, p.y), (lane, p.to[1])] if (p.x < lane) != (p.to[0] < lane) or abs(p.y - p.to[1]) > 3 else []
            last = now
            view = {"at": round(now, 2), "people": [{"id": p.id, "x": round(p.x, 2), "y": round(p.y, 2), "carry": p.carry and p.rest <= 0, "zone": zones.get(p.zone)} for p in people], "places": []}
            write(folder / "floor.json", json.dumps(view).encode())
