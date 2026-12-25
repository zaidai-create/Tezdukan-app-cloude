"""Finds people and cartons in a picture."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .engine import Engine
from .geometry import iou_matrix

MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


@dataclass(slots=True)
class Detection:
    kind: str
    score: float
    box: tuple[float, float, float, float]  # pixels of the picture that was given


class Detector:
    """An RF-DETR style network: image in, one box and one score per class for each query out.

    Beside `model.onnx` lies `model.json`: {"size": 384, "classes": {"person": 0, "carton": 1}}.
    """

    def __init__(self, folder: str | Path, threads: int = 2, backend: str | None = None, device: str = "CPU", streams: int = 1):
        folder = Path(folder)
        self.about = json.loads((folder / "model.json").read_text())
        self.size: int = self.about["size"]
        self.classes: dict[str, int] = self.about["classes"]
        self.engine = Engine(folder / "model.onnx", (1, 3, self.size, self.size), threads, backend, device, streams)
        self._logits = next(n for n in self.engine.outputs if "logit" in n or n == "labels")
        self._boxes = next(n for n in self.engine.outputs if "box" in n or n == "dets")

    def __call__(self, bgr: np.ndarray, threshold: float = 0.3) -> list[Detection]:
        h, w = bgr.shape[:2]
        shrink = w > self.size
        rgb = cv2.cvtColor(cv2.resize(bgr, (self.size, self.size), interpolation=cv2.INTER_AREA if shrink else cv2.INTER_LINEAR), cv2.COLOR_BGR2RGB)
        batch = ((rgb.astype(np.float32) / 255 - MEAN) / STD).transpose(2, 0, 1)[None]
        out = self.engine(np.ascontiguousarray(batch))
        scores = 1 / (1 + np.exp(-out[self._logits][0]))
        boxes = out[self._boxes][0]
        found: list[Detection] = []
        for kind, index in self.classes.items():
            for q in np.nonzero(scores[:, index] >= threshold)[0]:
                cx, cy, bw, bh = boxes[q]
                box = (max(0.0, float(cx - bw / 2)) * w, max(0.0, float(cy - bh / 2)) * h, min(1.0, float(cx + bw / 2)) * w, min(1.0, float(cy + bh / 2)) * h)
                found.append(Detection(kind, float(scores[q, index]), box))
        return sorted(found, key=lambda d: -d.score)

    def in_tiles(self, bgr: np.ndarray, across: int = 3, down: int = 2, overlap: float = 0.15, threshold: float = 0.4) -> list[Detection]:
        """Look at a large still picture piece by piece. Slow, so used only for the periodic look at
        what is standing in each zone, where small cartons matter and time does not."""
        h, w = bgr.shape[:2]
        tw, th = w / (across - (across - 1) * overlap), h / (down - (down - 1) * overlap)
        found: list[Detection] = []
        for j in range(down):
            for i in range(across):
                x0, y0 = i * tw * (1 - overlap), j * th * (1 - overlap)
                x1, y1 = min(w, x0 + tw), min(h, y0 + th)
                for d in self(bgr[int(y0) : int(y1), int(x0) : int(x1)], threshold):
                    bx0, by0, bx1, by1 = d.box
                    # A box cut by an inner tile edge is seen whole in the neighbouring tile.
                    m = 3
                    if (i > 0 and bx0 < m) or (i < across - 1 and bx1 > x1 - x0 - m) or (j > 0 and by0 < m) or (j < down - 1 and by1 > y1 - y0 - m):
                        continue
                    found.append(Detection(d.kind, d.score, (bx0 + int(x0), by0 + int(y0), bx1 + int(x0), by1 + int(y0))))
        return without_doubles(found)


def without_doubles(found: list[Detection], limit: float = 0.55) -> list[Detection]:
    kept: list[Detection] = []
    for kind in {d.kind for d in found}:
        group = sorted((d for d in found if d.kind == kind), key=lambda d: -d.score)
        boxes = np.array([d.box for d in group], np.float32)
        overlap = iou_matrix(boxes, boxes)
        gone = np.zeros(len(group), bool)
        for i in range(len(group)):
            if not gone[i]:
                kept.append(group[i])
                gone |= overlap[i] > limit
    return sorted(kept, key=lambda d: -d.score)
