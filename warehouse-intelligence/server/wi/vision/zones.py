"""Which place is a point in, and did a path cross the doorway?"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field

from .geometry import Point, along, inside, side


@dataclass
class View:
    """What a camera's picture means: its places, its doorway and its tie to the floor plan. All 0..1."""

    zones: list[tuple[str, list[list[float]]]] = field(default_factory=list)
    gate: dict | None = None

    def zone_at(self, point: Point) -> str | None:
        """Zones may overlap (a table inside a hall): the smallest one that holds the point wins."""
        hits = [(abs(_area(shape)), zone) for zone, shape in self.zones if inside(point, shape)]
        return min(hits)[1] if hits else None

    def ends(self, feet: Sequence[Point]) -> tuple[str | None, str | None]:
        """The places where a path begins and ends. The most common of the first and last few points,
        so one shaky box at a border does not decide."""
        k = max(1, min(5, len(feet) // 3))
        return _most([self.zone_at(p) for p in feet[:k]]), _most([self.zone_at(p) for p in feet[-k:]])

    def crossing(self, feet: Sequence[Point]) -> str | None:
        """'in', 'out' or None. Only a clear passage counts: from well on one side to well on the other."""
        if not self.gate or len(feet) < 2:
            return None
        a, b, ref = self.gate["a"], self.gate["b"], self.gate["inside"]
        sign = 1 if side(a, b, ref) > 0 else -1
        margin = 0.02
        was = None
        result = None
        for p in feet:
            t = along(a, b, p)
            if not -0.25 <= t <= 1.25:  # beside the doorway, behind a wall
                continue
            d = side(a, b, p) * sign
            now = "inside" if d > margin else "outside" if d < -margin else None
            if now and was and now != was:
                result = "in" if now == "inside" else "out"
            was = now or was
        return result


def _area(shape: Sequence[Point]) -> float:
    return sum(shape[i - 1][0] * p[1] - p[0] * shape[i - 1][1] for i, p in enumerate(shape)) / 2


def _most(values: list[str | None]) -> str | None:
    named = [v for v in values if v]
    return Counter(named).most_common(1)[0][0] if len(named) * 2 >= len(values) and named else None
