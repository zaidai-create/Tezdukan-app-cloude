"""Fits the small layer that learns on site, and the honest arithmetic for judging it.

A logistic layer on frozen picture descriptions: it trains in seconds on any computer, needs only
tens of examples to be useful, and cannot forget what the picture encoder knows."""

from __future__ import annotations

import math
from collections.abc import Sequence

import numpy as np

from ..vision.carry import Head


def fit(x: np.ndarray, y: np.ndarray, weight: np.ndarray | None = None, strength: float = 0.02, prior: Head | None = None, prior_strength: float = 0.0, steps: int = 25) -> Head:
    """Logistic regression by Newton steps (exact, no learning rate to tune).

    `prior` pulls the solution towards an earlier head, so a few answers adjust the factory model
    instead of replacing it."""
    x = np.asarray(x, np.float64)
    y = np.asarray(y, np.float64)
    w = np.ones(len(y)) if weight is None else np.asarray(weight, np.float64)
    w = w * len(w) / w.sum()
    if prior is not None:
        mean, scale = prior.mean.astype(np.float64), prior.scale.astype(np.float64)
    else:
        mean = x.mean(0)
        scale = 1 / (x.std(0) + 1e-3)
    z = np.c_[(x - mean) * scale, np.ones(len(x))]
    n, d = z.shape
    centre = np.zeros(d) if prior is None else np.r_[prior.weights, prior.bias].astype(np.float64)
    ridge = np.full(d, (strength if prior is None else prior_strength) * n)
    ridge[-1] = 1e-6 * n if prior is None else ridge[0] * 0.1  # the overall level may move more freely
    p = centre.copy()

    def loss(q: np.ndarray) -> float:
        s = z @ q
        return float((np.logaddexp(0, -s * (2 * y - 1)) * w).sum() + 0.5 * (ridge * (q - centre) ** 2).sum())

    now = loss(p)
    for _ in range(steps):
        s = np.clip(z @ p, -30, 30)
        q = 1 / (1 + np.exp(-s))
        gradient = z.T @ ((q - y) * w) + ridge * (p - centre)
        curve = np.maximum(q * (1 - q) * w, 1e-6)
        if n < d:  # fewer examples than numbers: solve the small system instead of the big one
            inv = 1 / ridge
            a = z * np.sqrt(curve)[:, None]
            small = np.eye(n) + (a * inv) @ a.T
            step = inv * gradient - inv * (a.T @ np.linalg.solve(small, a @ (inv * gradient)))
        else:
            step = np.linalg.solve((z * curve[:, None]).T @ z + np.diag(ridge), gradient)
        size = 1.0
        while size > 1e-3 and (new := loss(p - size * step)) > now + 1e-9:
            size /= 2
        if size <= 1e-3:
            break
        p, gain, now = p - size * step, now - new, new
        if gain < 1e-6 * max(1.0, now):
            break
    return Head(mean.astype(np.float32), scale.astype(np.float32), p[:-1].astype(np.float32), float(p[-1]))


def average_precision(y: np.ndarray, score: np.ndarray) -> float:
    order = np.argsort(-score, kind="stable")
    hits = np.asarray(y, float)[order]
    if hits.sum() == 0:
        return float("nan")
    return float((np.cumsum(hits) / np.arange(1, len(hits) + 1) * hits).sum() / hits.sum())


def area_under_curve(y: np.ndarray, score: np.ndarray) -> float:
    """Chance that a true case scores higher than a false one. Ties count half."""
    from scipy.stats import rankdata

    y = np.asarray(y, bool)
    a, b = int(y.sum()), int((~y).sum())
    if not a or not b:
        return float("nan")
    return float((rankdata(score)[y].sum() - a * (a + 1) / 2) / (a * b))


def log_loss(y: np.ndarray, p: np.ndarray) -> np.ndarray:
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return -np.where(np.asarray(y, bool), np.log(p), np.log(1 - p))


def at_least(right: int, total: int, z: float = 1.645) -> float:
    """The lowest true rate that fits what was seen (lower end of the Wilson interval, one-sided 95 %).
    19 right out of 20 is "95 %", but honestly it only proves about 79 %."""
    if total == 0:
        return 0.0
    p = right / total
    k = 1 + z * z / total
    return max(0.0, (p + z * z / (2 * total) - z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))) / k)


def balanced(y: Sequence[float]) -> np.ndarray:
    """Weights that give both answers the same say, however many of each there are."""
    y = np.asarray(y, float)
    a, b = max(y.sum(), 1), max((1 - y).sum(), 1)
    return np.where(y > 0.5, len(y) / (2 * a), len(y) / (2 * b))
