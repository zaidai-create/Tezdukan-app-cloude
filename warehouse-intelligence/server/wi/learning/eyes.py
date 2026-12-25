"""Learning to see this warehouse's own cartons: the slow part of learning. It runs at night.

A person was shown one part of a picture and said that every carton in it is marked, or corrected the
marks. Only such parts are learned from, never what the detector marked by itself.

Two things could go wrong, and both are tested before a new detector is used: it could do worse on
this warehouse's pictures, and it could forget how to see people, because the checked pictures show
an empty hall. So pictures with people that came with the product are mixed in and examined again."""

from __future__ import annotations

import datetime as dt
import importlib.util
import json
import logging
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

import cv2
import numpy as np

from ..config import Settings
from ..core.clock import is_open, local
from ..db import Database, Row
from ..vision.geometry import iou_matrix
from .data import Dataset, Example, freeze, place
from .gate import chance
from .loop import Keeper
from .models import digest, file_of

if TYPE_CHECKING:
    from ..vision.detector import Detector

log = logging.getLogger("wi.learning")
MARK = 0.4  # from this score on, the counting run treats a box as a carton


@dataclass(frozen=True)
class EyeSteps:
    first: int = 24  # newly checked pictures before training is worth a night
    exam: int = 5  # … of which at least this many are kept for the exam
    training: int = 300
    batch: int = 8
    longest: float = 240  # minutes
    shortest: float = 40  # with less time before opening, wait for the next night
    gain: float = 0.10  # at least a tenth fewer mistakes, or nothing changes
    luck: float = 0.10
    forget: float = 0.03  # how much it may lose on the pictures that came with the product
    after: int = 5  # checked pictures from the time after the switch, before it can be taken back


@dataclass
class Shot(Example):
    """A checked part of a picture. Boxes are 0..1 of that part."""

    path: str = ""
    region: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0)
    boxes: list[list[float]] = field(default_factory=list)
    cut: list[list[float]] = field(default_factory=list)  # half in, half out: proves nothing

    def picture(self, s: Settings) -> np.ndarray | None:
        whole = cv2.imread(str(s.data / self.path))
        if whole is None:
            return None
        h, w = whole.shape[:2]
        x0, y0, x1, y1 = self.region
        return whole[int(y0 * h) : max(int(y1 * h), int(y0 * h) + 1), int(x0 * w) : max(int(x1 * w), int(x0 * w) + 1)]


def shots(db: Database, s: Settings) -> list[Shot]:
    """Every part of a picture that a person has called right, each on its fixed side."""
    out = []
    for r in db.all("""select l.id::text as label, f.id::text as frame, f.camera_id::text as camera, f.at, f.path, f.boxes, f.region, l.created_at
                         from wi.label_fact l join wi.frame f on f.id = l.subject_id where l.task = 'detector' and l.value and l.replaced_by is null order by f.at, f.id"""):
        if not (s.data / r["path"]).exists():
            continue
        region = tuple(r["region"] or (0.0, 0.0, 1.0, 1.0))
        whole, cut = inside([b[2:6] for b in r["boxes"] if b[0] == "carton"], region)
        out.append(Shot(r["label"], r["frame"], True, r["at"], r["camera"], np.zeros((1, 1)), answered_at=r["created_at"], path=r["path"], region=region, boxes=whole, cut=cut))
    known = {r["subject"]: r["split"] for r in db.all("""select distinct on (l.subject_id) l.subject_id::text as subject, i.split::text as split from wi.dataset_item i
             join wi.label_fact l on l.id = i.label_id join wi.dataset d on d.id = i.dataset_id where d.task = 'detector' order by l.subject_id, d.version""")}
    place(out, known)
    return out


def inside(boxes: Sequence[Sequence[float]], region: Sequence[float]) -> tuple[list[list[float]], list[list[float]]]:
    """Boxes of the whole picture as boxes of one part: those in it, and those cut by its edge."""
    x0, y0, x1, y1 = region
    whole, cut = [], []
    for a, b, c, d in boxes:
        ia, ib, ic, id_ = max(a, x0), max(b, y0), min(c, x1), min(d, y1)
        if ic <= ia or id_ <= ib:
            continue
        share = (ic - ia) * (id_ - ib) / ((c - a) * (d - b))
        own = [(ia - x0) / (x1 - x0), (ib - y0) / (y1 - y0), (ic - x0) / (x1 - x0), (id_ - y0) / (y1 - y0)]
        (whole if share > 0.95 else cut).append(own)
    return whole, cut


def mistakes(found: Sequence[tuple[float, Sequence[float]]], truth: Sequence[Sequence[float]], unsure: Sequence[Sequence[float]] = (), overlap: float = 0.5) -> tuple[int, int, int]:
    """(right, missed, wrong) for one picture. Boxes in `unsure` places count neither way."""
    free = list(range(len(truth)))
    right = wrong = 0
    for _, box in sorted(found, key=lambda f: -f[0]):
        if free:
            over = iou_matrix(np.array([box], np.float32), np.array([truth[i] for i in free], np.float32))[0]
            best = int(np.argmax(over))
            if over[best] >= overlap:
                right += 1
                free.pop(best)
                continue
        if any(_part_in(box, u) > 0.4 for u in unsure):
            continue
        wrong += 1
    return right, len(free), wrong


def _part_in(a: Sequence[float], b: Sequence[float]) -> float:
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return max(0.0, w) * max(0.0, h) / max((a[2] - a[0]) * (a[3] - a[1]), 1e-9)


def look(detector: Detector, picture: np.ndarray, kind: str) -> list[tuple[float, list[float]]]:
    h, w = picture.shape[:2]
    return [(d.score, [d.box[0] / w, d.box[1] / h, d.box[2] / w, d.box[3] / h]) for d in detector(picture, MARK) if d.kind == kind]


Train = Callable[..., dict[str, Any]]


class EyeLearner(Keeper):
    task = "detector"

    def __init__(self, db: Database, s: Settings, steps: EyeSteps | None = None, train: Train | None = None):
        super().__init__(db, s)
        self.steps = steps or EyeSteps()
        self._train = train

    def check(self, now: dt.datetime | None = None) -> str | None:
        """Takes the step that is due, if any. Training itself only happens while the warehouse is closed."""
        now = now or dt.datetime.now(dt.UTC)
        active = self.model("active")
        site = self.db.one("select * from wi.site")
        if active is None or site is None or self.paused():
            return None
        all_shots = shots(self.db, self.s)
        if active["origin"] == "site" and (step := self._watch(all_shots, active)):
            return step
        fresh, _ = self.new_labels([x.label for x in all_shots])
        exam = [x for x in all_shots if x.split == "exam"]
        numbers: Row = {"new": len(fresh), "needed": self.steps.first, "pictures": len(all_shots), "exam": len(exam)}
        if len(fresh) < self.steps.first or len(exam) < self.steps.exam:
            if all_shots:
                self.note_once_a_day("not_yet", "waiting_for_answers", numbers, active, now)
            return None
        if self._train is None and importlib.util.find_spec("rfdetr") is None:
            self.note_once_a_day("not_yet", "no_training_packages", numbers, active, now)
            return None
        minutes = self.minutes_free(site, now)
        if minutes < self.steps.shortest:
            return None
        return self._learn(all_shots, active, min(minutes, self.steps.longest))

    def minutes_free(self, site: Row, now: dt.datetime) -> float:
        """How long the warehouse stays closed from now on, less a safety margin."""
        if is_open(now, site):
            return 0
        for m in range(15, 24 * 60, 15):
            if is_open(now + dt.timedelta(minutes=m), site):
                return m - 20
        return 24 * 60 if local(now, site) else 0

    # --- the steps ------------------------------------------------------------------------------------

    def _learn(self, all_shots: list[Shot], active: Row, minutes: float) -> str:
        key = str(uuid.uuid4())
        folder = Path("models") / "detector" / key
        out = self.s.folder(str(folder))
        train = [x for x in all_shots if x.split == "train"]
        exam = [x for x in all_shots if x.split == "exam"]
        came_with, asked_again = self.shelf.replay()
        samples = self._samples(train, out / "pictures")
        for own in samples:
            own["weight"] = 0.6 / len(samples)
        samples += [{**r, "weight": 0.4 / len(came_with)} for r in came_with]
        told = self.train()(samples, self.shelf.training_start(active), out, steps=self.steps.training, batch=self.steps.batch, minutes=minutes, threads=max(1, self.s.threads), log=log.info)
        for picture in (out / "pictures").glob("*"):
            picture.unlink()
        old, new = self.open(self.shelf.folder(active["path"])), self.open(out)
        better, reason, numbers = self.compare(old, new, exam, asked_again)
        data = Dataset(list(all_shots))
        with self.db.tx() as tx:
            frozen = freeze(tx, "detector", data)
            state = "candidate" if better else "rejected"
            row = tx.insert("model", {
                "id": key, "task": "detector", "version": self.next_version(tx), "status": state, "origin": "site", "path": str(folder), "sha256": digest(file_of(out, "detector")),
                "parent_id": active["id"], "dataset_id": frozen["id"], "settings": active["settings"], "metrics": {**numbers, "training": told},
            })
            if better:
                self.switch(tx, active, row)
            self.decide(tx, "promoted" if better else "rejected", reason, {**numbers, "learned_from": len(train), "training": told}, row, active)
        log.info("detector %s: %s (%s)", row["version"], "promoted" if better else "rejected", reason)
        return "promoted" if better else "rejected"

    def compare(self, old: Detector, new: Detector, exam: Sequence[Shot], came_with: Sequence[Row]) -> tuple[bool, str, Row]:
        rows = [(x, p) for x in exam if (p := x.picture(self.s)) is not None]
        a, b = (np.array([mistakes(look(d, p, "carton"), x.boxes, x.cut) for x, p in rows], float).reshape(-1, 3) for d in (old, new))
        wrong_a, wrong_b = a[:, 1:].sum(1), b[:, 1:].sum(1)
        numbers: Row = {"exam": len(rows), "cartons": int(a[:, :2].sum()), "old": _sum(a), "new": _sum(b), "luck": round(chance(wrong_a - wrong_b), 4)}
        lost = []
        for kind in ("person", "carton"):
            before, after = (self._recall(d, came_with, kind) for d in (old, new))
            numbers[f"kept_{kind}"] = [round(before, 3), round(after, 3)]
            if after < before - self.steps.forget:
                lost.append(kind)
        if wrong_b.sum() > wrong_a.sum() * (1 - self.steps.gain):
            return False, "not_better" if wrong_b.sum() >= wrong_a.sum() else "too_small", numbers
        if numbers["luck"] > self.steps.luck:
            return False, "maybe_luck", numbers
        if lost:
            return False, "forgets", numbers
        return True, "better", numbers

    def _watch(self, all_shots: list[Shot], active: Row) -> str | None:
        """Would the detector used before have made clearly fewer mistakes on what was checked since?"""
        before = self.before(active)
        seen = self.used(active)
        since = [x for x in all_shots if x.subject not in seen]
        if before is None or len(since) < self.steps.after:
            return None
        rows = [(x, p) for x in since if (p := x.picture(self.s)) is not None]
        a, b = (np.array([mistakes(look(d, p, "carton"), x.boxes, x.cut) for x, p in rows], float).reshape(-1, 3)
                for d in (self.open(self.shelf.folder(m["path"])) for m in (active, before)))
        gain = a[:, 1:].sum(1) - b[:, 1:].sum(1)
        if gain.mean() <= 0 or chance(gain) > 0.05:
            return None
        with self.db.tx() as tx:
            self.switch(tx, active, before)
            self.decide(tx, "rolled_back", "earlier_better", {"answers": len(rows), "old": _sum(a), "new": _sum(b)}, before, active)
        return "rolled_back"

    # --- helpers ----------------------------------------------------------------------------------------

    def open(self, folder: Path) -> Detector:
        from ..vision.detector import Detector

        return Detector(folder, self.s.threads, self.s.backend, self.s.device)

    def train(self) -> Train:
        if self._train is None:
            from .train_detector import train

            return train
        return self._train

    def _samples(self, train: Sequence[Shot], folder: Path) -> list[Row]:
        folder.mkdir(parents=True, exist_ok=True)
        out = []
        for x in train:
            picture = x.picture(self.s)
            if picture is not None:
                file = folder / f"{x.subject}.jpg"
                cv2.imwrite(str(file), picture, [cv2.IMWRITE_JPEG_QUALITY, 95])
                out.append({"image": str(file), "boxes": [["carton", *b] for b in x.boxes], "ignore": x.cut})
        return out

    def _recall(self, detector: Detector, rows: Sequence[Row], kind: str) -> float:
        right = total = 0
        for r in rows:
            truth = [b[1:5] for b in r["boxes"] if b[0] == kind]
            picture = cv2.imread(r["image"]) if truth else None
            if picture is not None:
                good, missed, _ = mistakes(look(detector, picture, kind), truth)
                right, total = right + good, total + good + missed
        return right / total if total else 1.0


def _sum(rows: np.ndarray) -> Row:
    right, missed, wrong = (int(v) for v in rows.sum(0)) if len(rows) else (0, 0, 0)
    return {"right": right, "missed": missed, "wrong": wrong}


def read_replay(folder: Path) -> tuple[list[Row], list[Row]]:
    """Pictures with exact truth that ship with the detector: (to learn from, to be examined on)."""
    file = folder / "replay.json"
    if not file.exists():
        return [], []
    rows = [{**r, "image": str(folder / r["image"])} for r in json.loads(file.read_text())]
    return [r for r in rows if not r.get("exam")], [r for r in rows if r.get("exam")]
