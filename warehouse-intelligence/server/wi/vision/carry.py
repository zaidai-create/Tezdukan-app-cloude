"""Is this person carrying or pushing cartons right now? And from where to where?

Each look at a person gives a probability. One look can be wrong, so looks are smoothed over time and
only a carry that lasts and goes somewhere becomes a movement."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .embed import PERSON
from .geometry import covered
from .tracker import Track

EXTRA = 5  # numbers added to the picture description: what the carton detector saw near the person
WIDTH = PERSON + EXTRA


def near_cartons(person: Sequence[float], cartons: Sequence[Sequence[float]]) -> np.ndarray:
    """Cartons at a person's body, as five numbers. `cartons` rows are (score, x0, y0, x1, y1)."""
    x0, y0, x1, y1 = person
    h, w = y1 - y0, x1 - x0
    reach = (x0 - 0.35 * h, y0, x1 + 0.35 * h, y1 + 0.05 * h)
    best = np.zeros(EXTRA, np.float32)
    total = 0.0
    for score, *box in cartons:
        size = max(box[2] - box[0], box[3] - box[1]) / h
        if size > 1.3 or covered(box, reach) < 0.7:
            continue
        total += score
        if score > best[0]:
            best[:4] = score, size, abs((box[0] + box[2]) / 2 - (x0 + x1) / 2) / max(w, 1e-6), ((box[1] + box[3]) / 2 - y0) / h
    best[4] = min(total, 4.0)
    return best


class Head:
    """The small part that learns on site: standardise, project, and one logistic layer. A few kilobytes."""

    def __init__(self, mean: np.ndarray, scale: np.ndarray, weights: np.ndarray, bias: float):
        self.mean, self.scale, self.weights, self.bias = mean, scale, weights, float(bias)

    def __call__(self, features: np.ndarray) -> np.ndarray:
        x = np.atleast_2d(features).astype(np.float32)
        z = ((x - self.mean) * self.scale) @ self.weights + self.bias
        return 1 / (1 + np.exp(-np.clip(z, -30, 30)))

    def save(self, path: str | Path, about: dict | None = None) -> None:
        np.savez_compressed(path, mean=self.mean, scale=self.scale, weights=self.weights, bias=self.bias, about=json.dumps(about or {}))

    @classmethod
    def load(cls, path: str | Path) -> Head:
        with np.load(path, allow_pickle=False) as f:
            return cls(f["mean"], f["scale"], f["weights"], float(f["bias"]))


@dataclass(slots=True)
class Look:
    at: float
    probability: float
    features: np.ndarray
    box: tuple[float, float, float, float]


@dataclass(slots=True)
class Carry:
    """One person moving cartons for a while, as one camera saw it."""

    track_id: int
    start: float
    end: float
    score: float
    looks: list[Look]
    path: list[tuple[float, float, float, float, float, float]]  # (time, box…, probability)
    ended_carrying: bool  # the person left the picture still carrying
    began_carrying: bool  # the person entered the picture already carrying
    around: list[tuple[float, float, float, float]] = field(default_factory=list)  # the person's boxes, also from shortly before and after

    @property
    def features(self) -> np.ndarray:
        """One description for the whole carry: the average of its clearest looks."""
        best = sorted(self.looks, key=lambda k: -k.probability)[: max(3, len(self.looks) // 2)]
        return np.mean([k.features for k in best], axis=0).astype(np.float32)

    @property
    def best(self) -> Look:
        """The look to show as a picture: likely, large and near the middle of the carry."""
        middle, span = (self.start + self.end) / 2, max(self.end - self.start, 1e-3)
        return max(self.looks, key=lambda k: k.probability + 0.3 * (k.box[3] - k.box[1]) / max(q.box[3] - q.box[1] for q in self.looks) - 0.2 * abs(k.at - middle) / span)


@dataclass(slots=True)
class CarryRules:
    # Chosen on 55 minutes of video with exact truth, see docs/RESULTS.md.
    low: float = 0.3  # leave the "carrying" state below this
    high: float = 0.5  # enter it above this
    memory_s: float = 0.7  # smoothing
    shortest_s: float = 0.8
    bridge_s: float = 1.6  # a gap this short (person behind a rack) does not end a carry
    least_travel: float = 0.0  # in body heights; 0 also reports cartons that are lifted where they stand
    around_s: float = 1.5  # somebody who walks away hides the carton with their back: the door still counts for this long
    settle_s: float = 2.4  # not carrying for this long: the carry before it is over
    longest_s: float = 90.0  # report a very long carry in parts instead of waiting for its end


@dataclass
class _Person:
    looks: list[Look] = field(default_factory=list)
    smooth: list[float] = field(default_factory=list)


class CarryFinder:
    """Collects looks per tracked person and cuts out carries when the person's track ends (or gets long)."""

    def __init__(self, rules: CarryRules | None = None):
        self.rules = rules or CarryRules()
        self._people: dict[int, _Person] = {}

    def look(self, track: Track, probability: float, features: np.ndarray, at: float) -> float:
        p = self._people.setdefault(track.id, _Person())
        if p.looks:
            k = float(np.exp(-(at - p.looks[-1].at) / self.rules.memory_s))
            smooth = k * p.smooth[-1] + (1 - k) * probability
        else:
            smooth = probability
        p.looks.append(Look(at, probability, features, tuple(float(v) for v in track.box)))
        p.smooth.append(smooth)
        return smooth

    def carrying(self, track_id: int) -> bool:
        p = self._people.get(track_id)
        return bool(p and p.smooth and p.smooth[-1] >= self.rules.high)

    def likely(self, track_id: int) -> float | None:
        p = self._people.get(track_id)
        return p.smooth[-1] if p and p.smooth else None

    def since(self) -> float | None:
        """When the oldest carry that is still going on began."""
        starts = [p.looks[0].at for p in self._people.values() if p.smooth and p.smooth[-1] >= self.rules.low and max(p.smooth) >= self.rules.high]
        return min(starts, default=None)

    def last_look(self, track_id: int) -> float:
        p = self._people.get(track_id)
        return p.looks[-1].at if p and p.looks else float("-inf")

    def settled(self, track: Track, at: float) -> list[Carry]:
        """Somebody may stay in view for an hour. Hands out carries that are over, without waiting for
        the person to leave, and forgets what is no longer needed."""
        p, r = self._people.get(track.id), self.rules
        if not p or len(p.looks) < 2:
            return []
        span = p.looks[-1].at - p.looks[0].at
        quiet = span > r.settle_s and all(v < r.low for v, k in zip(p.smooth, p.looks, strict=True) if at - k.at <= r.settle_s)
        if not quiet and span < r.longest_s:
            return []
        done = self.cut(track, p.looks, p.smooth) if max(p.smooth) >= r.high else []
        p.looks, p.smooth = p.looks[-1:], p.smooth[-1:]
        track.path = [q for q in track.path if q[0] >= p.looks[0].at - r.around_s]
        return done

    def finished(self, track: Track) -> list[Carry]:
        """The person's track ended: which carries were in it?"""
        p = self._people.pop(track.id, None)
        return self.cut(track, p.looks, p.smooth) if p else []

    def cut(self, track: Track, looks: list[Look], smooth: list[float] | None = None) -> list[Carry]:
        r = self.rules
        if not looks:
            return []
        # Smoothing forwards delays the start; averaging with a backwards pass puts it back in place.
        forward = smooth or self._pass(looks)
        level = [(a + b) / 2 for a, b in zip(forward, self._pass(looks[::-1])[::-1], strict=True)]
        spans: list[list[int]] = []
        on = False
        for i, v in enumerate(level):
            if v >= r.high or (on and v >= r.low):
                if not on:
                    first = i
                    while first > 0 and level[first - 1] >= r.low:
                        first -= 1
                    if spans and looks[first].at - looks[spans[-1][1]].at <= r.bridge_s:
                        spans[-1][1] = i
                    else:
                        spans.append([first, i])
                    on = True
                spans[-1][1] = i
            else:
                on = False
        found = []
        for a, b in spans:
            # The change happened somewhere between two looks: take the middle.
            start = (looks[a - 1].at + looks[a].at) / 2 if a > 0 and looks[a].at - looks[a - 1].at < 1.5 else looks[a].at
            end = (looks[b].at + looks[b + 1].at) / 2 if b + 1 < len(looks) and looks[b + 1].at - looks[b].at < 1.5 else looks[b].at
            part = [q for q in track.path if start - 0.05 <= q[0] <= end + 0.05]
            if end - start < r.shortest_s or len(part) < 2:
                continue
            boxes = np.array([q[1:5] for q in part])
            feet = np.c_[(boxes[:, 0] + boxes[:, 2]) / 2, boxes[:, 3]]
            height = float(np.median(boxes[:, 3] - boxes[:, 1]))
            travel = float(np.max(np.linalg.norm(feet - feet[0], axis=1))) / max(height, 1)
            if travel < r.least_travel:
                continue
            inside = looks[a : b + 1]
            times, values = [k.at for k in inside], [k.probability for k in inside]
            # The score of a carry is its typical look, not its best one: one lucky frame proves nothing.
            score = float(np.mean(sorted(values)[len(values) // 4 :]))
            path = [(q[0], q[1], q[2], q[3], q[4], float(np.interp(q[0], times, values))) for q in part]
            around = [(q[1], q[2], q[3], q[4]) for q in track.path if start - r.around_s <= q[0] <= end + r.around_s]
            found.append(Carry(track.id, start, end, score, inside, path, b >= len(looks) - 2, a <= 1, around))
        return found

    def _pass(self, looks: Sequence[Look]) -> list[float]:
        out: list[float] = []
        for i, k in enumerate(looks):
            if i == 0:
                out.append(k.probability)
                continue
            f = float(np.exp(-abs(k.at - looks[i - 1].at) / self.rules.memory_s))
            out.append(f * out[-1] + (1 - f) * k.probability)
        return out
