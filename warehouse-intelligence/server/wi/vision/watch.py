"""Watches one camera: from pictures to carries and to "somebody was here"."""

from __future__ import annotations

from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass, field

import cv2
import numpy as np

from .carry import Carry, CarryFinder, CarryRules, Head, near_cartons
from .detector import Detection, Detector
from .embed import PERSON_CROP, SIZE, Embedder
from .geometry import Floor, foot, square_crop
from .motion import MotionGate
from .now import Passing, Person, Scene
from .tracker import Track, Tracker
from .zones import View

SHOW_PASSING_S = 5.0


@dataclass
class Camera:
    id: str
    name: str
    main_url: str
    sub_url: str
    channel: int | None = None
    is_gate: bool = False
    read_tags: bool = False
    view: View = field(default_factory=View)
    floor: Floor | None = None
    gate_zones: frozenset[str] = frozenset()  # places of the kind "gate"


@dataclass
class Sight:
    """One carry as one camera saw it. Positions are 0..1 of the picture, floor positions in metres."""

    camera: str
    start: float
    end: float
    score: float
    track: list[list[float]]  # [time, x0, y0, x1, y1, probability]
    features: np.ndarray
    best_at: float
    direction: str | None = None  # in / out through the gate
    from_zone: str | None = None
    to_zone: str | None = None
    floor: list[tuple[float, float, float]] | None = None  # (time, x, y)
    began_carrying: bool = False
    ended_carrying: bool = False

    @property
    def height(self) -> float:
        return float(np.median([q[4] - q[2] for q in self.track]))


@dataclass
class Presence:
    """People in one place, without names."""

    camera: str
    zone: str | None
    start: float
    end: float
    people: int


@dataclass
class Models:
    """What the watchers share. The learning process may replace the head or the detector while running."""

    detector: Detector
    embedder: Embedder
    head: Head
    head_id: str | None = None
    detector_id: str | None = None
    # The head as it left the factory. A look counts as "maybe carrying" if either of the two thinks so.
    # A head that learned from many "no" answers could otherwise stop noticing things, and what is
    # never noticed is never asked about, so nobody would find out.
    scout: Head | None = None


@dataclass
class WatchRules:
    smallest_person: float = 0.07  # of the picture height; smaller people are too blurred to judge
    look_s: float = 0.35  # time between two looks at somebody who moves
    look_still_s: float = 2.0  # … and at somebody who stands
    looks_at_once: int = 5
    away_s: float = 20.0  # a place is empty after this long
    presence_s: float = 600.0  # report long presence in parts


class Watcher:
    def __init__(self, camera: Camera, models: Models, rules: WatchRules | None = None, carry: CarryRules | None = None):
        self.camera, self.models, self.rules = camera, models, rules or WatchRules()
        self.motion = MotionGate()
        self.tracker = Tracker()
        self.carries = CarryFinder(carry)
        self.people = 0
        self.last_person_at = float("-inf")
        self.last_at = float("-inf")
        self.scene = Scene(0.0)
        self.passed: deque[Passing] = deque(maxlen=20)
        self._sides: dict[int, str] = {}  # on which side of the door each person was last
        self._present: dict[str | None, Presence] = {}
        self._counts: dict[str | None, list[int]] = {}

    def step(self, picture: np.ndarray, at: float) -> list[Sight | Presence]:
        self.last_at = at
        moving = self.motion(picture, at)
        if not moving and not self.tracker.tracks:
            self.people = 0
            self._sides.clear()
            self.scene = Scene(at, [], self.scene.cartons, self._just_passed(at))  # goods stay where they are
            return list(self._gone(at))
        found = self.models.detector(picture, 0.25)
        people = [d for d in found if d.kind == "person"]
        cartons = [(d.score, *d.box) for d in found if d.kind == "carton"]
        seen, ended = self.tracker.update(people, at)
        steady = [t for t in seen if t.hits >= self.tracker.min_hits]
        self._look(picture, steady, cartons, at)
        h, w = picture.shape[:2]
        self.scene = self._scene(steady, cartons, at, w, h)
        out: list[Sight | Presence] = []
        for track in ended:
            out += [self._sight(c, w, h) for c in self.carries.finished(track)]
        for track in seen:
            out += [self._sight(c, w, h) for c in self.carries.settled(track, at)]
        self._presence(steady, at, w, h)
        out += self._gone(at)
        self.people = len(steady)
        if steady:
            self.last_person_at = at
        return out

    def finish(self, width: int, height: int) -> list[Sight | Presence]:
        out: list[Sight | Presence] = []
        for track in self.tracker.finish():
            out += [self._sight(c, width, height) for c in self.carries.finished(track)]
        out += self._present.values()
        self._present = {}
        return out

    def _scene(self, tracks: list[Track], cartons: list[tuple[float, ...]], at: float, w: int, h: int) -> Scene:
        people = []
        for t in tracks:
            box = tuple(float(v) / k for v, k in zip(t.box, (w, h, w, h), strict=True))
            feet = foot(box)
            people.append(Person(t.id, box, self.carries.likely(t.id), self.camera.view.zone_at(feet), self.camera.floor.at(feet) if self.camera.floor else None))  # type: ignore[arg-type]
            self._door(people[-1], at)
        return Scene(at, people, [(c[0], c[1] / w, c[2] / h, c[3] / w, c[4] / h) for c in cartons if c[0] >= 0.4], self._just_passed(at))

    def _door(self, p: Person, at: float) -> None:
        now, was = self.camera.view.side_of(p.box), self._sides.get(p.id)
        if now and was and now != was:
            self.passed.append(Passing(p.id, "in" if now == "inside" else "out", at, p.carry))
        if now:
            self._sides[p.id] = now

    def _just_passed(self, at: float) -> list[Passing]:
        return [p for p in self.passed if at - p.at < SHOW_PASSING_S]

    def _look(self, picture: np.ndarray, tracks: Iterable[Track], cartons: list[tuple[float, ...]], at: float) -> None:
        r = self.rules
        due = []
        for t in tracks:
            if t.box[3] - t.box[1] < r.smallest_person * picture.shape[0]:
                continue
            wait = r.look_s if _moves(t, at) or self.carries.carrying(t.id) else r.look_still_s
            late = at - self.carries.last_look(t.id) - wait
            if late >= -0.02:
                due.append((late, t))
        due = sorted(due, key=lambda d: -d[0])[: r.looks_at_once]
        if not due:
            return
        described = self.models.embedder.person([square_crop(picture, t.box, PERSON_CROP, SIZE) for _, t in due])
        for (_, t), numbers in zip(due, described, strict=True):
            features = np.r_[numbers, near_cartons(t.box, cartons)].astype(np.float32)
            likely = float(self.models.head(features)[0])
            if self.models.scout is not None:
                likely = max(likely, float(self.models.scout(features)[0]))
            self.carries.look(t, likely, features, at)

    def _sight(self, c: Carry, w: int, h: int) -> Sight:
        track = [[q[0], q[1] / w, q[2] / h, q[3] / w, q[4] / h, q[5]] for q in c.path]
        feet = [foot(q[1:5]) for q in track]
        view, cam = self.camera.view, self.camera
        start, end = view.ends(feet)
        direction = view.crossing([q[1:5] for q in track]) or view.crossing([(q[0] / w, q[1] / h, q[2] / w, q[3] / h) for q in c.around])
        if direction is None and not view.gate and cam.gate_zones and start != end:
            # No line drawn across the door: judge by the place where the carry begins or ends.
            if start in cam.gate_zones and c.began_carrying:
                direction = "in"
            elif end in cam.gate_zones and c.ended_carrying:
                direction = "out"
        floor = None
        if cam.floor:
            xy = cam.floor.many(np.array(feet))
            floor = [(q[0], float(x), float(y)) for q, (x, y) in zip(track, xy, strict=True)]
        # Judged as a whole, in exactly the form in which people's answers teach it.
        score = float(self.models.head(c.features)[0])
        return Sight(cam.id, c.start, c.end, score, track, c.features, c.best.at, direction, start, end, floor, c.began_carrying, c.ended_carrying)

    def _presence(self, tracks: list[Track], at: float, w: int, h: int) -> None:
        here: dict[str | None, int] = {}
        for t in tracks:
            x, y = foot(t.box)
            zone = self.camera.view.zone_at((x / w, y / h))
            here[zone] = here.get(zone, 0) + 1
        for zone, people in here.items():
            p = self._present.get(zone)
            if p is None:
                p = self._present[zone] = Presence(self.camera.id, zone, at, at, people)
                self._counts[zone] = []
            p.end = at
            # Two boxes on one person for a moment must not count as two people.
            recent = self._counts[zone] = [*self._counts[zone][-4:], people]
            p.people = max(p.people if len(recent) > 2 else 1, sorted(recent)[len(recent) // 2])

    def _gone(self, at: float) -> Iterable[Presence]:
        r = self.rules
        for zone, p in list(self._present.items()):
            if at - p.end > r.away_s or p.end - p.start > r.presence_s:
                del self._present[zone]
                if p.end - p.start >= 1.0:
                    yield p


def _moves(t: Track, at: float) -> bool:
    """Has this person moved a tenth of their height in the last second?"""
    recent = [q for q in t.path[-12:] if at - q[0] <= 1.2]
    if len(recent) < 2:
        return True
    a, b = recent[0], recent[-1]
    height = max(b[4] - b[2], 1)
    return abs((a[1] + a[3]) - (b[1] + b[3])) / 2 + abs(a[4] - b[4]) > 0.1 * height


def drawn(picture: np.ndarray, found: Iterable[Detection]) -> np.ndarray:
    """The picture with boxes, for tests and for the setup screen."""
    out = picture.copy()
    for d in found:
        x0, y0, x1, y1 = map(int, d.box)
        cv2.rectangle(out, (x0, y0), (x1, y1), (60, 180, 75) if d.kind == "carton" else (200, 120, 30), 2)
    return out
