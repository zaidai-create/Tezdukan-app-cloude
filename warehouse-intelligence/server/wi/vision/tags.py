"""Reads printed AprilTags: carton labels (tagStandard41h12) and badges and place signs (tag36h11).

A camera reads such a tag from about three times further away than a QR code of the same size, but it
still needs roughly 30 to 40 pixels across. `docs/LIMITS.md` has the measured distances."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import cv2
import numpy as np

CARTON, BADGE = "tagStandard41h12", "tag36h11"


@dataclass(frozen=True)
class Tag:
    family: str
    number: int
    x: float  # centre, pixels of the given picture
    y: float
    size: float  # length of one side, pixels
    margin: float


class TagReader:
    def __init__(self, families: Sequence[str] = (CARTON, BADGE), threads: int = 2, least_margin: float = 25.0):
        import ctypes

        from pupil_apriltags import Detector
        from pupil_apriltags.bindings import _ApriltagFamily

        self.least_margin = least_margin
        # The wrapper frees every family twice when it is thrown away, which can crash the program.
        # A reader lives as long as its process, so nothing is freed by hand.
        Detector.__del__ = lambda self: None
        self._detector = d = Detector(families=families[0], nthreads=threads, quad_decimate=1.0)
        # The Python wrapper takes several families but uses only one, and rounds the sharpening to a
        # whole number (0). Both are set here in the library itself.
        d.tag_detector_ptr.contents.decode_sharpening = 0.4
        for family in families[1:]:
            create = getattr(d.libc, f"{family}_create")
            create.restype = ctypes.POINTER(_ApriltagFamily)
            d.tag_families[family] = create()
            d.libc.apriltag_detector_add_family_bits(d.tag_detector_ptr, d.tag_families[family], 1)

    def __call__(self, bgr: np.ndarray, area: Sequence[float] | None = None) -> list[Tag]:
        """Tags in the picture, or in one area of it. Small areas are enlarged, which finds smaller tags."""
        x0, y0 = 0, 0
        gray = bgr if bgr.ndim == 2 else cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        if area is not None:
            h, w = gray.shape
            x0, y0 = max(0, int(area[0])), max(0, int(area[1]))
            gray = gray[y0 : min(h, int(area[3]) + 1), x0 : min(w, int(area[2]) + 1)]
            if min(gray.shape) < 12:
                return []
        zoom = 2.0 if max(gray.shape) <= 900 else 1.0
        if zoom != 1.0:
            gray = cv2.resize(gray, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_CUBIC)
        found = []
        for t in self._detector.detect(np.ascontiguousarray(gray)):
            # The number of corrected bits decides between "read" and "guessed". No guesses here.
            if t.hamming > 1 or t.decision_margin < self.least_margin:
                continue
            family = t.tag_family.decode()
            side = float(np.mean([np.linalg.norm(t.corners[i] - t.corners[i - 1]) for i in range(4)])) / zoom
            found.append(Tag(family, int(t.tag_id), t.center[0] / zoom + x0, t.center[1] / zoom + y0, side, float(t.decision_margin)))
        return found


def agreed(sightings: Sequence[Sequence[Tag]], family: str, least: int = 2) -> list[int]:
    """Numbers read in at least `least` separate pictures: a single misread never names a carton."""
    count: dict[int, int] = {}
    for tags in sightings:
        for number in {t.number for t in tags if t.family == family}:
            count[number] = count.get(number, 0) + 1
    return sorted((n for n, c in count.items() if c >= least), key=lambda n: -count[n])
