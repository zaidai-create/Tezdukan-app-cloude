"""Live pictures for a demo without cameras: the shipped films one after the other, and people walking on
the plan. The boxes are what the models saw in these films, not drawn by hand."""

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

from ..config import Settings
from ..db import Database
from ..vision.now import pack, wanted, write
from .pool import Film, Pool
from .world import CAMERAS, STORES, ZONES

log = logging.getLogger("wi.demo")
FPS = 10
QUIET_S = 5.0  # between two films nobody is there

# Free floor of the hall: corners of the ways between the heaps, and which of them are joined.
WAYS = {
    "Gate": (1.2, 4.6), "Receiving": (2.7, 3.2), "Dispatch": (2.4, 5.9), "Soap corner": (3.6, 2.4), "Tea side": (8.0, 2.85), "Middle heap": (6.2, 4.4), "Back wall": (8.2, 4.4),
    "Wall side": (8.0, 7.1), "Opening table": (3.9, 7.0), "Door side": (1.7, 6.9), "middle": (3.7, 4.0), "corner": (5.0, 7.0), "aisle": (6.6, 3.4),
}
JOINED = [("Gate", "Receiving"), ("Gate", "Dispatch"), ("Receiving", "Soap corner"), ("Receiving", "middle"), ("Dispatch", "Door side"), ("Dispatch", "middle"), ("Dispatch", "Opening table"),
          ("Soap corner", "middle"), ("middle", "aisle"), ("middle", "Opening table"), ("aisle", "Tea side"), ("aisle", "Middle heap"), ("aisle", "Back wall"), ("Opening table", "corner"), ("corner", "Wall side")]


def way(start: str, end: str) -> list[tuple[float, float]]:
    """The corners somebody passes between two places."""
    back: dict[str, str] = {start: start}
    line = [start]
    for here in line:
        for a, b in JOINED:
            there = b if a == here else a if b == here else None
            if there and there not in back:
                back[there] = here
                line.append(there)
    out = [end]
    while out[-1] != start:
        out.append(back[out[-1]])
    return [WAYS[p] for p in reversed(out)][1:]


@dataclass
class Reel:
    """What one camera shows, round and round."""

    pictures: list[bytes]
    views: list[dict[str, Any]]
    size: list[int]


@dataclass
class Walker:
    """Somebody who goes from place to place on the plan, now and then with a carton."""

    id: int
    x: float
    y: float
    path: list[tuple[float, float]]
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
        self.reels: dict[str, Reel] = {}

    def start(self) -> None:
        cameras = {r["name"]: str(r["id"]) for r in self.db.all("select id, name from wi.camera")}
        zones = {r["name"]: str(r["id"]) for r in self.db.all("select id, name from wi.zone")}
        films = [f for f in self.pool.films if (f.name, "clip") in self.pool.files]
        for i, name in enumerate(CAMERAS):
            if name in cameras and (reel := self._reel(name, [f for f in films if f.camera == name], i)):
                self.reels[cameras[name]] = reel
        for work in (lambda: self._health(list(cameras.values())), self._pictures, lambda: self._plan(zones), self._wanted):
            t = threading.Thread(target=work, daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        for t in self._threads:
            t.join(3)

    def _reel(self, name: str, films: list[Film], late: int) -> Reel | None:
        """Films with a quiet while between them. `late`: not everything happens at the same moment."""
        out = Reel([], [], [0, 0])
        still = next((x for x in self.pool.stills if x.camera == name), None)
        nobody: list[Any] = [None, None]
        if still:
            picture = cv2.imread(str(self.s.data / "demo" / f"{still.name}.jpg"))
            small = cv2.resize(picture, (960, 540), interpolation=cv2.INTER_AREA)
            cartons = [[b[1], *b[2:6]] for b in still.boxes if b[0] == "carton"]
            nobody = [cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 78])[1].tobytes(), {"people": [], "cartons": cartons}]
            out.size = [960, 540]
        for i, film in enumerate(films):
            if nobody[0]:
                pause = int(FPS * (QUIET_S + (late * 1.7 if i == 0 else 0)))
                out.pictures += [nobody[0]] * pause
                out.views += [nobody[1]] * pause
            pictures, size = self._open(film)
            out.size = size
            for n, picture in enumerate(pictures):
                out.pictures.append(picture)
                out.views.append(_seen(film, n / FPS))
        if nobody[0]:
            out.pictures.append(nobody[0])
            out.views.append(nobody[1])
        return out if out.pictures else None

    def _open(self, film: Film) -> tuple[list[bytes], list[int]]:
        path = self.s.data / self.pool.files[film.name, "clip"][0]  # type: ignore[index]
        cap, pictures = cv2.VideoCapture(str(path)), []
        rate = cap.get(cv2.CAP_PROP_FPS) or 12
        size = [int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))]
        n = 0
        while True:
            ok, picture = cap.read()
            if not ok:
                break
            while len(pictures) <= n * FPS / rate:
                pictures.append(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 74])[1].tobytes())
            n += 1
        return pictures, size

    def _health(self, cameras: list[str]) -> None:
        """The screens show a camera as stopped when its program has not reported for a while."""
        while not self._stop.is_set():
            self.db.run("update wi.camera_health set checked_at = now() where camera_id = any(%s::uuid[])", (cameras,))
            self._stop.wait(20)

    def _wanted(self) -> None:
        while not self._stop.wait(2):
            try:
                self.pool.films_for_wanted(self.db, self.dice)
            except Exception:
                log.exception("no film for a wanted moment")

    def _pictures(self) -> None:
        folder, shown = self.s.quick("live"), dict.fromkeys(self.reels, 0.0)
        start = time.time()
        while not self._stop.wait(1 / FPS):
            now = time.time()
            for camera, reel in self.reels.items():
                if now - shown[camera] < 2 and not wanted(folder, camera):
                    continue
                shown[camera] = now
                i = int((now - start) * FPS) % len(reel.pictures)
                view = {"at": round(now, 3), **reel.views[i], "size": reel.size}
                if "passed" in view:
                    view["passed"] = [{**p, "at": round(now - p["ago"], 3)} for p in view["passed"]]
                write(folder / f"{camera}.now", pack(view, reel.pictures[i]))

    def _plan(self, zones: dict[str, str]) -> None:
        places = [z for z in ZONES if z != "Gate"]
        people = [Walker(i + 1, *WAYS[z], [], z) for i, z in enumerate(("Receiving", "Soap corner", "Wall side"))]
        folder, last = self.s.quick("live"), time.time()
        while not self._stop.wait(0.35):
            now = time.time()
            for p in people:
                left = 1.15 * (now - last)
                if p.rest > 0:
                    p.rest -= now - last
                    continue
                while left > 0 and p.path:
                    tx, ty = p.path[0]
                    far = math.hypot(tx - p.x, ty - p.y)
                    if far <= left:
                        p.x, p.y = p.path.pop(0)
                        left -= far
                    else:
                        p.x += (tx - p.x) / far * left
                        p.y += (ty - p.y) / far * left
                        left = 0
                if not p.path:
                    p.rest, p.carry = self.dice.uniform(2, 14), self.dice.random() < 0.45
                    goes = self.dice.choice([z for z in (STORES if p.carry else places) if z != p.zone])
                    p.path, p.zone = way(p.zone, goes), goes
            last = now
            view = {"at": round(now, 2), "people": [{"id": p.id, "x": round(p.x, 2), "y": round(p.y, 2), "carry": p.carry and p.rest <= 0, "zone": zones.get(p.zone)} for p in people], "places": []}
            write(folder / "floor.json", json.dumps(view).encode())


def _seen(film: Film, t: float) -> dict[str, Any]:
    """What the models saw at this second of the film."""
    now = min(film.live, key=lambda x: abs(x[0] - t), default=None)
    view: dict[str, Any] = {"people": [], "cartons": []}
    if now and abs(now[0] - t) < 0.4:
        view["people"] = [{"id": p[0], "box": p[1:5], "carry": p[5]} for p in now[1]]
    if passed := [{"id": who, "way": way, "ago": t - at, "carry": carry} for at, who, way, carry in film.passed if 0 <= t - at < 5]:
        view["passed"] = passed
    return view
