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
WIDTH = 768  # 384 for the whole picture + 384 averaged over its parts


class Embedder:
    def __init__(self, folder: str | Path, threads: int = 2, backend: str | None = None, device: str = "CPU"):
        self.engine = Engine(Path(folder) / "model.onnx", (1, 3, SIZE, SIZE), threads, backend, device)
        self._out = next((n for n in self.engine.outputs if "hidden" in n), self.engine.outputs[0])

    def __call__(self, crops: Sequence[np.ndarray]) -> np.ndarray:
        rows = np.zeros((len(crops), WIDTH), np.float32)
        for i, crop in enumerate(crops):
            if crop.shape[:2] != (SIZE, SIZE):
                crop = cv2.resize(crop, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
            rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 255
            tokens = self.engine(np.ascontiguousarray(((rgb - MEAN) / STD).transpose(2, 0, 1)[None]))[self._out][0]
            head, parts = tokens[0], tokens[1:].mean(0)
            rows[i] = np.r_[head / (np.linalg.norm(head) + 1e-6), parts / (np.linalg.norm(parts) + 1e-6)]
        return rows
