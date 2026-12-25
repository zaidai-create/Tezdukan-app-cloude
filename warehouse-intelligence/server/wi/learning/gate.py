"""Is a new model really better than the one in use? It has to prove it, on answers it never saw.

The numbers are small here (tens of answers, not thousands), so luck is taken seriously: a new model
must win by more than chance would explain, and it may not get worse on any single camera."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ..vision.carry import Head
from .data import Example, rows
from .head import area_under_curve, at_least, average_precision, balanced, fit, log_loss

STRENGTHS = (0.003, 0.01, 0.03, 0.1, 0.3)


@dataclass(frozen=True)
class Needs:
    exam: int = 20  # answers before an exam means anything
    each: int = 5  # … of which at least this many "yes" and this many "no"
    luck: float = 0.10  # how often chance alone may produce a win this large
    gain: float = 0.02  # a smaller gain is not worth a change, even if it is real
    camera: int = 8  # answers from one camera before it is judged by itself
    recall_loss: float = 0.05  # on the factory's own examples: what it could do before, it must still do
    sure: float = 0.95  # the model decides alone only where it is right at least this often


NEEDS = Needs()


@dataclass
class Verdict:
    better: bool
    reason: str  # a code; wi.core.wording has the sentence for people
    numbers: dict[str, Any] = field(default_factory=dict)


def movement_scores(head: Head | Callable[[np.ndarray], np.ndarray], examples: Sequence[Example]) -> np.ndarray:
    """One number per movement, made the same way as in the running system: the most certain camera counts."""
    return np.array([float(np.max(head(e.views))) for e in examples])


def groups_of(examples: Sequence[Example], parts: int = 5) -> np.ndarray:
    """Splits answers into parts for cross-checking. Neighbours in time stay together."""
    order = sorted(range(len(examples)), key=lambda i: examples[i].at)
    part, out, last = -1, np.zeros(len(examples), int), None
    for i in order:
        if last is None or (examples[i].at - last).total_seconds() > 300:
            part += 1
        out[i], last = part, examples[i].at
    # Deal the moments out evenly instead of by day, so that every part has some of each.
    return out % parts


def fit_site(train: Sequence[Example], factory: Head, anchors: tuple[np.ndarray, np.ndarray] | None, strength: float) -> Head:
    """The factory head, pulled towards this warehouse's answers. The factory's own examples (made with
    exact truth) are mixed in with a small say, so that it does not forget what it could do."""
    x, y, w = rows(train)
    w = w * balanced(y)
    if anchors is not None and len(anchors[0]):
        ax, ay = anchors
        aw = balanced(ay) * (0.5 * w.sum() / len(ay))
        x, y, w = np.concatenate([x, ax]), np.concatenate([y, ay]), np.concatenate([w, aw])
    return fit(x, y, w, prior=factory, prior_strength=strength)


def cross_check(train: Sequence[Example], factory: Head, anchors: tuple[np.ndarray, np.ndarray] | None, strength: float) -> np.ndarray:
    """A score for every answer from a model that learned without it and without its neighbours in time."""
    part = groups_of(train)
    out = np.full(len(train), np.nan)
    for p in np.unique(part):
        inside = [e for e, q in zip(train, part, strict=True) if q != p]
        asked = [i for i, q in enumerate(part) if q == p]
        if len({e.yes for e in inside}) < 2:
            out[asked] = movement_scores(factory, [train[i] for i in asked])
            continue
        out[asked] = movement_scores(fit_site(inside, factory, anchors, strength), [train[i] for i in asked])
    return out


def make(train: Sequence[Example], factory: Head, anchors: tuple[np.ndarray, np.ndarray] | None = None) -> tuple[Head, float, np.ndarray]:
    """Trains a candidate. How far it may move away from the factory model is chosen by cross-checking."""
    y = np.array([e.yes for e in train])
    tried = [(float(log_loss(y, s).mean()), k, s) for k in STRENGTHS for s in [cross_check(train, factory, anchors, k)]]
    _, strength, scores = min(tried, key=lambda t: t[0])
    return fit_site(train, factory, anchors, strength), strength, scores


def chance(gain: np.ndarray, rounds: int = 4000, seed: int = 5) -> float:
    """How often would a win this large appear if both models were equally good? Each answer's result
    is flipped at random between the two, many times."""
    if not len(gain) or gain.mean() <= 0:
        return 1.0
    signs = np.random.default_rng(seed).choice((-1.0, 1.0), (rounds, len(gain)))
    return float(((signs * gain).mean(1) >= gain.mean() - 1e-12).mean())


def measure(y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    y = np.asarray(y, bool)
    return {
        "answers": len(y), "yes": int(y.sum()), "right": int(((p >= 0.5) == y).sum()), "loss": round(float(log_loss(y, p).mean()), 4),
        "auc": round(area_under_curve(y, p), 4) if 0 < y.sum() < len(y) else None, "ap": round(average_precision(y, p), 4) if y.any() else None,
        "found": round(float((p[y] >= 0.5).mean()), 4) if y.any() else None, "false_alarms": round(float((p[~y] >= 0.5).mean()), 4) if (~y).any() else None,
    }  # type: ignore[dict-item]


def judge(y: Sequence[bool], cameras: Sequence[str], old: np.ndarray, new: np.ndarray, needs: Needs = NEEDS) -> Verdict:
    """Both models answered the same questions. Is the new one better?"""
    truth = np.asarray(y, bool)
    numbers: dict[str, Any] = {"old": measure(truth, old), "new": measure(truth, new)}
    if len(truth) < needs.exam or min(truth.sum(), (~truth).sum()) < needs.each:
        return Verdict(False, "too_few", numbers)
    gain = log_loss(truth, old) - log_loss(truth, new)
    numbers["luck"] = round(chance(gain), 4)
    worse = {}
    for camera in set(cameras):
        here = np.array([c == camera for c in cameras])
        if here.sum() >= needs.camera:
            wrong_old, wrong_new = int(((old[here] >= 0.5) != truth[here]).sum()), int(((new[here] >= 0.5) != truth[here]).sum())
            if gain[here].mean() < 0 and wrong_new >= wrong_old + 2:
                worse[camera] = [wrong_old, wrong_new]
    numbers["worse_cameras"] = worse
    if gain.mean() <= 0:
        return Verdict(False, "not_better", numbers)
    if gain.mean() < needs.gain:
        return Verdict(False, "too_small", numbers)
    if numbers["luck"] > needs.luck:
        return Verdict(False, "maybe_luck", numbers)
    if worse:
        return Verdict(False, "worse_camera", numbers)
    return Verdict(True, "better", numbers)


def keeps_recall(old: Head, new: Head, anchors: tuple[np.ndarray, np.ndarray] | None, needs: Needs = NEEDS, level: float = 0.5) -> tuple[bool, float, float]:
    """A model that says "no" to everything makes few mistakes in a quiet warehouse. This stops it."""
    if anchors is None or not (anchors[1] > 0.5).any():
        return True, 1.0, 1.0
    x = anchors[0][anchors[1] > 0.5]
    a, b = float((old(x) >= level).mean()), float((new(x) >= level).mean())
    return b >= a - needs.recall_loss, a, b


def thresholds(y: Sequence[bool], p: np.ndarray, needs: Needs = NEEDS) -> dict[str, float | None]:
    """From which score on may the model decide alone? Only where the answers prove it: the lowest rate
    that fits the evidence must reach the target. Until then every movement stays "to be checked"."""
    truth, p = np.asarray(y, bool), np.asarray(p, float)
    no = _proven_from(~truth, 1 - p, needs.sure)
    return {"yes": _proven_from(truth, p, needs.sure), "no": None if no is None else 1 - no}


def _proven_from(right: np.ndarray, score: np.ndarray, sure: float, edge: int = 10) -> float | None:
    """The lowest score, never under one half, from which on `sure` is proven. The answers closest to
    that limit are looked at on their own too: hundreds of easy ones must not hide that it guesses there."""
    order = np.argsort(-score, kind="stable")
    order = order[score[order] >= 0.5]
    r, s = right[order], score[order]
    total = np.cumsum(r)
    for i in range(len(r) - 1, -1, -1):
        if i + 1 < len(r) and s[i + 1] == s[i]:
            continue  # equal scores are decided the same way, so they are counted together
        if at_least(int(total[i]), i + 1) >= sure and r[max(0, i + 1 - edge) : i + 1].mean() >= 0.9:
            return float(s[i])
    return None
