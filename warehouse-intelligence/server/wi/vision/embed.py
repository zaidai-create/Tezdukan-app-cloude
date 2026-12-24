"""Describes a picture as a list of numbers, so that similar pictures get similar numbers.

DINOv2 (Apache-2.0) was trained by Meta on 142 million pictures without labels. It stays frozen; all
learning on site happens in a small layer on top of it, which is why learning is quick and safe."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import cv2
import numpy as np

from .detector import MEAN, STD
from .engine import Engine

SIZE = 224
WHOLE = 768  # 384 for the whole picture + 384 averaged over its parts: for products and similar pictures
PERSON = 1536  # whole picture, then head and chest, middle, and legs: for "is this person carrying?"


class Embedder:
    def __init__(self, folder: str | Path, threads: int = 2, backend: str | None = None, device: str = "CPU", streams: int = 1):
        self.engine = Engine(Path(folder) / "model.onnx", (1, 3, SIZE, SIZE), threads, backend, device, streams)
        self._out = next((n for n in self.engine.outputs if "hidden" in n), self.engine.outputs[0])

    def _tokens(self, crop: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        if crop.shape[:2] != (SIZE, SIZE):
            crop = cv2.resize(crop, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 255
        tokens = self.engine(np.ascontiguousarray(((rgb - MEAN) / STD).transpose(2, 0, 1)[None]))[self._out][0]
        return tokens[0], tokens[1:].reshape(16, 16, -1)

    def __call__(self, crops: Sequence[np.ndarray]) -> np.ndarray:
        rows = np.zeros((len(crops), WHOLE), np.float32)
        for i, crop in enumerate(crops):
            head, grid = self._tokens(crop)
            rows[i] = np.r_[_unit(head), _unit(grid.mean((0, 1)))]
        return rows

    def person(self, crops: Sequence[np.ndarray]) -> np.ndarray:
        """Crops of `PERSON_CROP` body heights with the person in the middle. Keeping the parts of the
        body apart matters: averaging over the whole crop loses a small carton in the arms (measured:
        area under the curve 0.87 → 0.90 on unseen parts of a synthetic warehouse)."""
        rows = np.zeros((len(crops), PERSON), np.float32)
        for i, crop in enumerate(crops):
            head, g = self._tokens(crop)
            rows[i] = np.r_[_unit(head), _unit(g[0:8, 4:12].mean((0, 1))), _unit(g[4:12, 4:12].mean((0, 1))), _unit(g[8:16].mean((0, 1)))]
        return rows


PERSON_CROP = 1.15


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v) + 1e-6)
