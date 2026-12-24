"""Several cameras may see one carry, and one camera may lose a person behind a rack and find them
again. This puts such sights together, so that one physical happening is one movement."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np

from .watch import Camera, Sight


@dataclass
class FuseRules:
    near_m: float = 2.2  # two cameras see the same person when their floor positions agree this well
    walk_m_s: float = 2.2
    gap_floor_s: float = 8.0  # hand-over between cameras tied to the floor plan
    gap_zone_s: float = 4.0  # … and between cameras that only share a named place
    gap_same_s: float = 4.0  # the same camera lost and found the person
    wait_s: float = 10.0  # wait this long for other cameras before reporting
    alone_s: float = 0.3  # … unless no other camera can see the same place
    longest_wait_s: float = 45.0
    remember_s: float = 150.0  # a late sight still joins its movement


@dataclass
class Happening:
    sights: list[Sight] = field(default_factory=list)
    saved: int = 0  # how many sights are already in the database
    movement: str | None = None

    @property
    def start(self) -> float:
        return min(s.start for s in self.sights)

    @property
    def end(self) -> float:
        return max(s.end for s in self.sights)

    @property
    def score(self) -> float:
        return max(s.score for s in self.sights)

    def summary(self) -> dict[str, object]:
        """Direction from whichever camera saw the doorway; places from the first and last sight."""
        order = sorted(self.sights, key=lambda s: s.start)
        crossed = [s for s in order if s.direction]
        direction = max(crossed, key=lambda s: s.score).direction if crossed else "inside"
        start = next((s.from_zone for s in order if s.from_zone), None)
        end = next((s.to_zone for s in sorted(order, key=lambda s: -s.end) if s.to_zone), None)
        return {"direction": direction, "from_zone": start, "to_zone": end}


class Fuser:
    def __init__(self, cameras: Mapping[str, Camera], rules: FuseRules | None = None):
        self.cameras, self.rules = cameras, rules or FuseRules()
        self.open: list[Happening] = []

    def add(self, sight: Sight) -> Happening:
        fits = [(cost, i) for i, h in enumerate(self.open) if (cost := self._cost(h, sight)) is not None]
        # Without a floor plan, two candidates cannot be told apart: a new movement is the honest answer.
        clear = [f for f in fits if f[0] < 1.0]
        if clear:
            chosen = self.open[min(clear)[1]]
        elif len(fits) == 1:
            chosen = self.open[fits[0][1]]
        else:
            chosen = Happening()
            self.open.append(chosen)
        chosen.sights.append(sight)
        return chosen

    def ready(self, now: float, carrying: Mapping[str, float] | None = None) -> list[Happening]:
        """Happenings with something new to report. `carrying`: the cameras that are still watching a
        carry, and since when; it may turn out to be the same one."""
        r = self.rules
        out = []
        for h in self.open:
            if len(h.sights) == h.saved:
                continue
            quiet = now - h.end
            others = self._others({s.camera for s in h.sights})
            still = any(since < h.end + r.gap_floor_s for camera, since in (carrying or {}).items() if camera in others)
            if quiet >= r.longest_wait_s or (quiet >= (r.wait_s if others else r.alone_s) and not still):
                out.append(h)
        self.open = [h for h in self.open if len(h.sights) != h.saved or now - h.end < r.remember_s]
        return out

    def _others(self, seen_by: set[str]) -> set[str]:
        """The other cameras that could show the same carry: they are tied to the same floor plan or
        share a place. A camera that stands alone need not be waited for, and a late sight still joins."""
        mine = [self.cameras[c] for c in seen_by if c in self.cameras]
        places = {zone for c in mine for zone, _ in c.view.zones}
        floor = any(c.floor for c in mine)
        return {key for key, c in self.cameras.items() if key not in seen_by and ((floor and c.floor) or places & {zone for zone, _ in c.view.zones})}

    def _cost(self, h: Happening, s: Sight) -> float | None:
        """None: not the same happening. Below 1: clearly the same. From 1: the same if nothing else fits."""
        best: float | None = None
        for other in h.sights:
            if other.camera == s.camera:
                overlap = min(other.end, s.end) - max(other.start, s.start)
                if overlap > 0.5:
                    return None  # one camera cannot see one person twice at the same moment
                cost = self._same_camera(other, s)
            else:
                cost = self._other_camera(other, s)
            if cost is not None and (best is None or cost < best):
                best = cost
        return best

    def _same_camera(self, a: Sight, b: Sight) -> float | None:
        if b.start < a.start:
            a, b = b, a
        gap = b.start - a.end
        if gap > self.rules.gap_same_s or not (a.ended_carrying and b.began_carrying):
            return None
        (_, ax0, _, ax1, ay1, _), (_, bx0, _, bx1, by1, _) = a.track[-1], b.track[0]
        far = float(np.hypot((ax0 + ax1 - bx0 - bx1) / 2 * 16 / 9, ay1 - by1)) / max(a.height, b.height, 1e-3)
        reach = 0.8 + 1.2 * max(gap, 0)
        return 0.9 * far / reach if far <= reach else None

    def _other_camera(self, a: Sight, b: Sight) -> float | None:
        r = self.rules
        overlap = min(a.end, b.end) - max(a.start, b.start)
        shortest = min(a.end - a.start, b.end - b.start)
        if a.floor and b.floor:
            if overlap >= max(0.6, 0.35 * shortest):
                times = np.linspace(max(a.start, b.start), min(a.end, b.end), 12)
                far = float(np.median(np.linalg.norm(_at(a.floor, times) - _at(b.floor, times), axis=1)))
                return 0.99 * far / r.near_m if far <= r.near_m else None
            if b.start < a.start:
                a, b = b, a
            gap = b.start - a.end
            far = float(np.linalg.norm(np.array(a.floor[-1][1:]) - np.array(b.floor[0][1:])))  # type: ignore[index]
            reach = r.near_m + r.walk_m_s * max(gap, 0)
            return 0.99 * far / reach if gap <= r.gap_floor_s and far <= reach else None
        if overlap >= max(0.6, 0.5 * shortest):
            # They share a named place, or one of them leads into the other's.
            shared = {a.from_zone, a.to_zone} & {b.from_zone, b.to_zone} - {None}
            return 1.0 if shared else None
        if b.start < a.start:
            a, b = b, a
        gap = b.start - a.end
        joined = a.to_zone is not None and a.to_zone == b.from_zone
        return 1.5 if gap <= r.gap_zone_s and joined and a.ended_carrying and b.began_carrying else None


def _at(path: list[tuple[float, float, float]], times: np.ndarray) -> np.ndarray:
    p = np.array(path)
    return np.c_[np.interp(times, p[:, 0], p[:, 1]), np.interp(times, p[:, 0], p[:, 2])]
