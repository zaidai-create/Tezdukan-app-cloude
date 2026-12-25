"""Which place is a point in, and did a path cross the doorway?"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field

from .geometry import Box, Point, along, foot, inside, side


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
        k = max(1, min(3, len(feet) // 3))
        return _most([self.zone_at(p) for p in feet[:k]]), _most([self.zone_at(p) for p in feet[-k:]])

    def side_of(self, box: Box) -> str | None:
        """'inside' or 'outside' when a person is clearly on one side of the doorway. None: on the line,
        beside the doorway (behind a wall), or no line is drawn."""
        if not self.gate:
            return None
        a, b, ref = self.gate["a"], self.gate["b"], self.gate["inside"]
        feet = foot(box)
        if not -0.25 <= along(a, b, feet) <= 1.25:
            return None
        # The box of somebody close to the camera trembles more: an arm goes out and its middle moves.
        length = max(1e-9, ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5)
        shake = 0.12 * (box[2] - box[0]) * abs(b[1] - a[1]) / length + 0.03 * (box[3] - box[1]) * abs(b[0] - a[0]) / length
        d = side(a, b, feet) * (1 if side(a, b, ref) > 0 else -1)
        margin = max(0.02, shake)
        return "inside" if d > margin else "outside" if d < -margin else None

    def crossing(self, boxes: Sequence[Box]) -> str | None:
        """'in', 'out' or None. Only a clear passage counts: from well on one side to well on the other."""
        was = result = None
        for box in boxes:
            now = self.side_of(box)
            if now and was and now != was:
                result = "in" if now == "inside" else "out"
            was = now or was
        return result


def _area(shape: Sequence[Point]) -> float:
    return sum(shape[i - 1][0] * p[1] - p[0] * shape[i - 1][1] for i, p in enumerate(shape)) / 2


def _most(values: list[str | None]) -> str | None:
    named = [v for v in values if v]
    return Counter(named).most_common(1)[0][0] if len(named) * 2 >= len(values) and named else None
