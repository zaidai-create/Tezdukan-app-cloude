"""Is each camera really watching? A camera that is off, covered, turned away or frozen must be
reported: otherwise "nothing happened" could just mean "nobody was looking"."""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass
class Health:
    status: str = "ok"
    fps: float = 0.0
    sharpness: float = 0.0
    brightness: float = 0.0
    shift: float = 0.0  # how far the camera has turned since setup, as a share of the picture width
    detail: str | None = None


def small(bgr: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(cv2.resize(bgr, (352, 198), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)


def _edges(gray: np.ndarray) -> np.ndarray:
    # Edges stay the same when lights change; brightness does not.
    g = cv2.GaussianBlur(gray, (5, 5), 0)
    e = np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
    return np.minimum(e, np.percentile(e, 98))


def shift_between(before: np.ndarray, now: np.ndarray) -> tuple[float, float]:
    """(how far the view moved as a share of the width, how sure 0..1). Two small grey pictures."""
    window = cv2.createHanningWindow((before.shape[1], before.shape[0]), cv2.CV_32F)
    (dx, dy), sure = cv2.phaseCorrelate(_edges(before), _edges(now), window)
    return float(np.hypot(dx, dy)) / before.shape[1], float(sure)


def alike(before: np.ndarray, now: np.ndarray) -> float:
    """How much of the old picture's edges are still where they were, 0..1."""
    a, b = _edges(before), _edges(now)
    a, b = a - a.mean(), b - b.mean()
    return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-6))


class HealthCheck:
    def __init__(self, reference: np.ndarray | None = None, wanted_fps: float = 5.0):
        self.reference = reference  # small grey picture from setup, with nobody in view
        self.wanted_fps = wanted_fps
        self._usual_sharpness: float | None = None
        self._last: np.ndarray | None = None
        self._same = 0
        self._moved = 0

    def __call__(self, bgr: np.ndarray | None, fps: float) -> Health:
        if bgr is None or fps < 0.3:
            return Health("offline", fps, detail="no picture arrives")
        gray = small(bgr)
        h = Health(fps=fps, brightness=float(gray.mean()), sharpness=float(cv2.Laplacian(gray, cv2.CV_32F).var()))
        # A live camera always has a little noise. Exactly equal pictures mean a frozen stream.
        self._same = self._same + 1 if self._last is not None and np.array_equal(gray, self._last) else 0
        self._last = gray
        if self._same >= 3:
            h.status, h.detail = "frozen", "the picture stands still"
            return h
        if h.brightness < 14 and gray.std() < 9:
            h.status, h.detail = "dark", "no light"
            return h
        usual = self._usual_sharpness
        flat = gray.std() < 7 or (usual is not None and h.sharpness < 0.12 * usual)
        if flat and h.brightness >= 14:
            h.status, h.detail = "covered", "covered, dirty or out of focus"
            return h
        self._usual_sharpness = h.sharpness if usual is None else 0.98 * usual + 0.02 * h.sharpness
        if self.reference is not None:
            same = alike(self.reference, gray)
            h.shift, sure = shift_between(self.reference, gray)
            # People and new stacks change parts of the picture; a turned camera changes all of it.
            turned = (same < 0.25 and (h.shift > 0.02 or sure < 0.03)) or (h.shift > 0.03 and sure > 0.15 and same < 0.6)
            self._moved = self._moved + 1 if turned else 0
            if self._moved >= 3:
                h.status, h.detail = "moved", "the camera points somewhere else than at setup"
        return h
