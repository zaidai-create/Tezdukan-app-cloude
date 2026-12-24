"""Is anything moving? Cheap enough to run on every frame, so that the detector runs only when it matters."""

from __future__ import annotations

import cv2
import numpy as np


class MotionGate:
    def __init__(self, area: float = 0.0012, hold_s: float = 2.0):
        self.area, self.hold_s = area, hold_s
        self._back = cv2.createBackgroundSubtractorMOG2(history=300, varThreshold=28, detectShadows=False)
        self._until = -1.0
        self._frames = 0
        self.ratio = 0.0

    def __call__(self, bgr: np.ndarray, at: float) -> bool:
        small = cv2.resize(bgr, (256, 144), interpolation=cv2.INTER_AREA)
        gray = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), (5, 5), 0)
        # Lights switched on or off change everything at once: learn the new picture quickly.
        mask = self._back.apply(gray, learningRate=0.5 if self.ratio > 0.6 else (0.05 if self._frames < 25 else -1))
        self._frames += 1
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        self.ratio = float(np.count_nonzero(mask)) / mask.size
        if self._frames <= 5 or self.area < self.ratio:
            self._until = at + self.hold_s
        return at <= self._until
