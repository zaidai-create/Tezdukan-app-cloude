"""Follows people and cartons from frame to frame.

The idea of ByteTrack (match confident boxes first, then try the weak ones on what is left) with a
constant-speed prediction. At 5 pictures a second a walking person can move more than their own
width between frames, so matching also accepts boxes that are near but no longer overlapping."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment

from .detector import Detection
from .geometry import iou_matrix


@dataclass(slots=True)
class Track:
    id: int
    kind: str
    box: np.ndarray
    score: float
    first_at: float
    last_at: float
    speed: np.ndarray = field(default_factory=lambda: np.zeros(4, np.float32))
    hits: int = 1
    # (time, x0, y0, x1, y1, score) for every frame it was seen in
    path: list[tuple[float, float, float, float, float, float]] = field(default_factory=list)

    def expected(self, at: float) -> np.ndarray:
        return self.box + self.speed * min(at - self.last_at, 1.0)


class Tracker:
    def __init__(self, keep_s: float = 1.6, sure: float = 0.45, start: float = 0.5, min_hits: int = 2):
        self.keep_s, self.sure, self.start, self.min_hits = keep_s, sure, start, min_hits
        self.tracks: list[Track] = []
        self._next = 1

    def update(self, found: Sequence[Detection], at: float) -> tuple[list[Track], list[Track]]:
        """Returns the tracks seen in this frame and the tracks that have just ended."""
        seen: list[Track] = []
        for kind in {d.kind for d in found} | {t.kind for t in self.tracks}:
            boxes = [d for d in found if d.kind == kind]
            strong = [d for d in boxes if d.score >= self.sure]
            weak = [d for d in boxes if d.score < self.sure]
            free = [t for t in self.tracks if t.kind == kind]
            for group, limit in ((strong, 0.95), (weak, 0.65)):
                pairs = self._match(free, group, at, limit)
                for t, d in pairs:
                    self._extend(t, d, at)
                    seen.append(t)
                taken = {id(t) for t, _ in pairs}
                used = {id(d) for _, d in pairs}
                free = [t for t in free if id(t) not in taken]
                if group is strong:
                    for d in group:
                        if id(d) not in used and d.score >= self.start:
                            t = Track(self._next, kind, np.array(d.box, np.float32), d.score, at, at, path=[(at, *d.box, d.score)])
                            self._next += 1
                            self.tracks.append(t)
                            seen.append(t)
        ended = [t for t in self.tracks if at - t.last_at > self.keep_s]
        self.tracks = [t for t in self.tracks if at - t.last_at <= self.keep_s]
        return seen, [t for t in ended if t.hits >= self.min_hits]

    def finish(self) -> list[Track]:
        ended, self.tracks = [t for t in self.tracks if t.hits >= self.min_hits], []
        return ended

    @staticmethod
    def _match(tracks: list[Track], found: list[Detection], at: float, limit: float) -> list[tuple[Track, Detection]]:
        if not tracks or not found:
            return []
        a = np.array([t.expected(at) for t in tracks], np.float32)
        b = np.array([d.box for d in found], np.float32)
        size = np.sqrt(np.maximum((a[:, 2] - a[:, 0]) * (a[:, 3] - a[:, 1]), 1))[:, None]
        centre = lambda x: (x[:, :2] + x[:, 2:]) / 2  # noqa: E731
        far = np.linalg.norm(centre(a)[:, None] - centre(b)[None], axis=2) / size
        # A person does not halve or double in height between two frames.
        ratio = np.abs(np.log(np.maximum(a[:, 3] - a[:, 1], 1))[:, None] - np.log(np.maximum(b[:, 3] - b[:, 1], 1))[None])
        cost = 1 - iou_matrix(a, b) * 0.7 - np.clip(1 - far / 1.2, 0, 1) * 0.3 + np.clip(ratio - 0.35, 0, None)
        rows, cols = linear_sum_assignment(cost)
        return [(tracks[i], found[j]) for i, j in zip(rows, cols, strict=True) if cost[i, j] < limit]

    @staticmethod
    def _extend(t: Track, d: Detection, at: float) -> None:
        box = np.array(d.box, np.float32)
        gap = max(at - t.last_at, 1e-3)
        t.speed = 0.6 * t.speed + 0.4 * (box - t.box) / gap if t.hits > 1 else (box - t.box) / gap
        t.box, t.last_at, t.score = box, at, d.score
        t.hits += 1
        t.path.append((at, *d.box, d.score))
