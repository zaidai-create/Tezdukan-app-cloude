"""Shapes in the picture and on the floor. Points are (x, y); boxes are (x0, y0, x1, y1)."""

from __future__ import annotations

from collections.abc import Sequence

import cv2
import numpy as np

Point = Sequence[float]
Box = Sequence[float]


def iou(a: Box, b: Box) -> float:
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    inter = w * h
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter)


def iou_matrix(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    if len(a) == 0 or len(b) == 0:
        return np.zeros((len(a), len(b)), np.float32)
    lt = np.maximum(a[:, None, :2], b[None, :, :2])
    rb = np.minimum(a[:, None, 2:4], b[None, :, 2:4])
    wh = np.clip(rb - lt, 0, None)
    inter = wh[..., 0] * wh[..., 1]
    area = lambda x: (x[:, 2] - x[:, 0]) * (x[:, 3] - x[:, 1])  # noqa: E731
    return inter / np.maximum(area(a)[:, None] + area(b)[None, :] - inter, 1e-9)


def covered(inner: Box, outer: Box) -> float:
    """How much of `inner` lies inside `outer`, 0 to 1."""
    w = min(inner[2], outer[2]) - max(inner[0], outer[0])
    h = min(inner[3], outer[3]) - max(inner[1], outer[1])
    area = (inner[2] - inner[0]) * (inner[3] - inner[1])
    return max(0.0, w) * max(0.0, h) / area if area > 0 else 0.0


def foot(box: Box) -> tuple[float, float]:
    """Where a person stands: the middle of the bottom edge."""
    return (box[0] + box[2]) / 2, box[3]


def inside(point: Point, polygon: Sequence[Point]) -> bool:
    x, y = point
    hit = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        (xi, yi), (xj, yj) = polygon[i], polygon[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def side(a: Point, b: Point, p: Point) -> float:
    """Positive on one side of the line a-b, negative on the other. In units of distance from it."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    return (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / max(1e-9, (dx * dx + dy * dy) ** 0.5)


def along(a: Point, b: Point, p: Point) -> float:
    """Position of p along a-b: 0 at a, 1 at b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    return ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / max(1e-9, dx * dx + dy * dy)


class Floor:
    """Turns a point in a camera picture (0..1) into metres on the floor plan."""

    def __init__(self, pairs: Sequence[Sequence[float]]):
        if len(pairs) < 4:
            raise ValueError("At least four points are needed to tie a camera to the floor plan.")
        data = np.asarray(pairs, np.float64)
        matrix, _ = cv2.findHomography(data[:, :2], data[:, 2:4], cv2.RANSAC if len(pairs) > 5 else 0, 0.35)
        if matrix is None or abs(np.linalg.det(matrix)) < 1e-9:
            raise ValueError("These points lie on one line. Choose points spread over the floor.")
        self.matrix = matrix
        self.error = float(np.sqrt(np.mean(np.sum((self.many(data[:, :2]) - data[:, 2:4]) ** 2, 1))))

    def many(self, points: np.ndarray) -> np.ndarray:
        p = np.c_[np.asarray(points, np.float64), np.ones(len(points))] @ self.matrix.T
        return p[:, :2] / p[:, 2:3]

    def at(self, point: Point) -> tuple[float, float]:
        x, y = self.many(np.asarray([point]))[0]
        return float(x), float(y)


def square_crop(image: np.ndarray, box: Box, scale: float, size: int) -> np.ndarray:
    """A square cut-out around a box, padded with the picture's edge, resized to size×size."""
    h, w = image.shape[:2]
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    half = max(box[2] - box[0], box[3] - box[1]) * scale / 2
    x0, y0, x1, y1 = (round(v) for v in (cx - half, cy - half, cx + half, cy + half))
    x1, y1 = max(x1, x0 + 2), max(y1, y0 + 2)
    cut = image[max(0, y0) : min(h, y1), max(0, x0) : min(w, x1)]
    if cut.size == 0:
        return np.zeros((size, size, 3), np.uint8)
    pads = (max(0, -y0), max(0, y1 - h), max(0, -x0), max(0, x1 - w))
    if any(pads):
        cut = cv2.copyMakeBorder(cut, *pads, cv2.BORDER_REPLICATE)
    shrink = cut.shape[0] > size
    return cv2.resize(cut, (size, size), interpolation=cv2.INTER_AREA if shrink else cv2.INTER_LINEAR)
