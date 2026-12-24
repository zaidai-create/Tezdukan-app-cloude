"""What the cameras see at this very moment, for the screen: pictures with their boxes, and people as
dots on the floor plan. Nothing of this is stored, and a dot is never a name."""

from __future__ import annotations

import json
import struct
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from ..core.files import put

WANTED_S = 8.0  # somebody is watching this camera: the screen asks again well within this time


@dataclass(frozen=True)
class Person:
    id: int  # number of the track in this camera
    box: tuple[float, float, float, float]  # 0..1 of the picture
    carry: float | None  # how likely this person carries a carton
    zone: str | None
    floor: tuple[float, float] | None  # metres


@dataclass(frozen=True)
class Passing:
    """Somebody has just gone through the door. Only for the screen, to show it at once: what is written
    down follows a moment later, when the whole carry has been judged."""

    id: int  # number of the track
    way: str  # in / out
    at: float
    carry: float | None


@dataclass(frozen=True)
class Scene:
    """One analysed picture of one camera."""

    at: float
    people: list[Person] = field(default_factory=list)
    cartons: list[tuple[float, float, float, float, float]] = field(default_factory=list)  # score, box
    passed: Sequence[Passing] = ()

    def view(self) -> dict[str, Any]:
        out: dict[str, Any] = {"at": round(self.at, 3), "people": [{"id": p.id, "box": _short(p.box), "carry": None if p.carry is None else round(p.carry, 2)} for p in self.people],
                               "cartons": [[round(c[0], 2), *_short(c[1:])] for c in self.cartons]}
        if self.passed:
            out["passed"] = [{"id": p.id, "way": p.way, "at": round(p.at, 3), "carry": None if p.carry is None else round(p.carry, 2)} for p in self.passed]
        return out


def _short(values: Any) -> list[float]:
    return [round(float(v), 4) for v in values]


# --- one file per camera: the picture and its boxes together, so they always belong to each other --------


def pack(view: dict[str, Any], jpeg: bytes) -> bytes:
    head = json.dumps(view, separators=(",", ":")).encode()
    return struct.pack(">I", len(head)) + head + jpeg


def unpack(data: bytes) -> tuple[dict[str, Any], bytes]:
    n = struct.unpack(">I", data[:4])[0]
    return json.loads(data[4 : 4 + n]), data[4 + n :]


def seen(path: Path, not_older_than: float) -> dict[str, Any] | None:
    """Only what was seen, without reading the picture."""
    try:
        with path.open("rb") as f:
            view = json.loads(f.read(struct.unpack(">I", f.read(4))[0]))
    except (OSError, ValueError, struct.error):
        return None
    return view if view["at"] > not_older_than else None


def write(path: Path, data: bytes) -> None:
    put(path, data, brief=True)


def want(folder: Path, camera: str) -> None:
    """Called by the web server while somebody looks at a camera: it then gets every picture."""
    (folder / f"{camera}.want").touch()


def wanted(folder: Path, camera: str) -> bool:
    try:
        return time.time() - (folder / f"{camera}.want").stat().st_mtime < WANTED_S
    except FileNotFoundError:
        return False


# --- the floor plan -----------------------------------------------------------------------------------------


@dataclass
class Dot:
    id: int
    x: float
    y: float
    at: float
    carry: float | None
    zone: str | None


class Plan:
    """Puts what all cameras see onto one floor plan. Two cameras that see the same person give one dot,
    and the dot keeps its number when the person walks from one camera's view into the next."""

    def __init__(self, near_m: float = 1.8, walk_m_s: float = 2.2, keep_s: float = 2.0):
        self.near_m, self.walk_m_s, self.keep_s = near_m, walk_m_s, keep_s
        self.dots: list[Dot] = []
        self._next = 1

    def update(self, scenes: Mapping[str, Scene], now: float) -> list[Dot]:
        fresh = self._together({c: s for c, s in scenes.items() if now - s.at < 1.5})
        pairs = sorted(
            (far, i, j) for i, d in enumerate(self.dots) for j, f in enumerate(fresh)
            if (far := float(np.hypot(d.x - f.x, d.y - f.y))) <= self.near_m + self.walk_m_s * (now - d.at)
        )
        old: dict[int, Dot] = {}
        used: set[int] = set()
        for _, i, j in pairs:
            if i not in used and j not in old:
                old[j] = self.dots[i]
                used.add(i)
        for j, f in enumerate(fresh):
            f.at = now
            if j in old:
                f.id = old[j].id
            else:
                f.id, self._next = self._next, self._next + 1
        self.dots = fresh + [d for i, d in enumerate(self.dots) if i not in used and now - d.at < self.keep_s]
        return self.dots

    def _together(self, scenes: Mapping[str, Scene]) -> list[Dot]:
        groups: list[tuple[set[str], list[tuple[float, float, float]], list[Person]]] = []  # cameras, (x, y, weight), people
        for camera, scene in sorted(scenes.items()):
            for p in scene.people:
                if p.floor is None:
                    continue
                near = [(float(np.hypot(x - p.floor[0], y - p.floor[1])), g) for g in groups if camera not in g[0] for x, y in [_middle(g[1])]]
                far, group = min(near, key=lambda n: n[0], default=(np.inf, None))
                if group is None or far > self.near_m:
                    group = (set(), [], [])
                    groups.append(group)
                group[0].add(camera)
                group[1].append((*p.floor, max(p.box[3] - p.box[1], 0.01)))  # who stands nearer to a camera is placed better by it
                group[2].append(p)
        out = []
        for _, points, people in groups:
            x, y = _middle(points)
            out.append(Dot(0, x, y, 0.0, max((p.carry for p in people if p.carry is not None), default=None), next((p.zone for p in people if p.zone), None)))
        return out


def _middle(points: list[tuple[float, float, float]]) -> tuple[float, float]:
    p = np.array(points)
    return float(np.average(p[:, 0], weights=p[:, 2])), float(np.average(p[:, 1], weights=p[:, 2]))


def places(scenes: Mapping[str, Scene], now: float) -> list[dict[str, Any]]:
    """People in places seen only by cameras that are not tied to the plan: how many, not where exactly."""
    count: dict[str, tuple[int, int]] = {}
    for scene in scenes.values():
        if now - scene.at > 1.5:
            continue
        here: dict[str, list[Person]] = {}
        for p in scene.people:
            if p.floor is None and p.zone:
                here.setdefault(p.zone, []).append(p)
        for zone, people in here.items():
            count[zone] = max(count.get(zone, (0, 0)), (len(people), sum((p.carry or 0) >= 0.5 for p in people)))
    return [{"zone": z, "people": n, "carry": c} for z, (n, c) in sorted(count.items())]
