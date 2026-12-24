"""Turns people's answers into training data. Nothing else ever becomes training data.

Every example comes from `label_fact`, a table that only a person's answer can write to. Each one is
put on one of two sides and stays there for ever: most are for learning, about one in five is kept
for the exam and is never learned from. Things that happened within a few minutes of each other go to
the same side, because two pictures of one busy moment would make the exam too easy."""

from __future__ import annotations

import datetime as dt
import hashlib
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ..db import Database, Tx
from ..vision.carry import WIDTH

NEAR = dt.timedelta(minutes=5)
LONGEST = dt.timedelta(minutes=20)  # on a busy day everything follows closely; a moment still has to end
EXAM_ONE_IN = 5
SAME = 0.985  # two descriptions this alike teach nothing new


@dataclass
class Example:
    """One answered movement. `views` has one row for every camera that saw it."""

    label: str
    subject: str
    yes: bool
    at: dt.datetime
    camera: str
    views: np.ndarray
    split: str = "train"
    audit: bool = False
    answered_at: dt.datetime | None = None


@dataclass
class Dataset:
    examples: list[Example] = field(default_factory=list)

    def side(self, split: str) -> list[Example]:
        return [e for e in self.examples if e.split == split]

    def count(self) -> dict[str, int]:
        return {"train": len(self.side("train")), "exam": len(self.side("exam")), "duplicates": len(self.side("duplicate")), "yes": sum(e.yes for e in self.examples), "no": sum(not e.yes for e in self.examples)}


def unpack(blob: bytes, width: int = WIDTH) -> np.ndarray:
    return np.frombuffer(blob, np.float16).astype(np.float32).reshape(-1, width)


def rows(examples: Sequence[Example]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """For fitting: every camera's view is a row. A movement seen by three cameras counts once, not three times."""
    if not examples:
        return np.zeros((0, WIDTH), np.float32), np.zeros(0), np.zeros(0)
    x = np.concatenate([e.views for e in examples])
    y = np.concatenate([np.full(len(e.views), float(e.yes)) for e in examples])
    w = np.concatenate([np.full(len(e.views), 1 / len(e.views)) for e in examples])
    return x, y, w


# --- which side -------------------------------------------------------------------------------------


def place(examples: Iterable[Example], known: dict[str, str]) -> None:
    """Puts each example on its side. `known`: the side of everything used before, which never changes.

    New ones are first gathered into moments. Of every five moments, one goes to the exam: which one
    is chance, how many is not, and yes and no are drawn separately. So a small warehouse cannot end
    up with an exam that is too short or that has only one kind of answer."""
    ordered = sorted(examples, key=lambda e: (e.at, e.subject))
    moments: list[list[Example]] = []
    for e in ordered:
        if moments and e.at - moments[-1][-1].at <= NEAR and e.at - moments[-1][0].at <= LONGEST:
            moments[-1].append(e)
        else:
            moments.append([e])
    new: list[list[Example]] = []
    count = {(yes, side): 0 for yes in (True, False) for side in ("train", "exam")}
    for moment in moments:
        used = [e for e in moment if e.subject in known]
        for e in used:
            e.split = known[e.subject]
        if not used:
            new.append(moment)
            continue
        for e in moment:
            if e.subject not in known:
                e.split = min(used, key=lambda u: abs(u.at - e.at)).split
        if (key := (_mostly(moment), used[0].split)) in count:
            count[key] += 1
    for yes in (True, False):
        drawn = sorted((m for m in new if _mostly(m) == yes), key=lambda m: _lot(m[0].subject))
        total = len(drawn) + count[yes, "train"] + count[yes, "exam"]
        due = max(0, round(total / EXAM_ONE_IN) - count[yes, "exam"])
        for i, moment in enumerate(drawn):
            for e in moment:
                e.split = "exam" if i < due else "train"


def _mostly(moment: Sequence[Example]) -> bool:
    return 2 * sum(e.yes for e in moment) >= len(moment)


def _lot(subject: str) -> bytes:
    return hashlib.sha256(subject.encode()).digest()


def drop_doubles(examples: Sequence[Example], limit: float = SAME) -> None:
    """Marks examples that repeat an earlier one. In the exam only repeats of the same moment are
    dropped, whichever side the first one is on: something that really happens every day should count
    every day, but the exam must not ask for a picture that was in the lesson a minute before."""
    for yes in (True, False):
        learned: list[tuple[np.ndarray, dt.datetime]] = []
        for split in ("train", "exam"):
            group = sorted((e for e in examples if e.split == split and e.yes == yes), key=lambda e: (e.at, e.subject))
            kept: list[tuple[np.ndarray, dt.datetime]] = list(learned)
            for e in group:
                v = unit(e.views.mean(0))
                if any(float(v @ k) > limit and (split == "train" or abs(at - e.at) <= NEAR) for k, at in kept):
                    e.split = "duplicate"
                else:
                    kept.append((v, e.at))
            learned = kept


def unit(v: np.ndarray) -> np.ndarray:
    """Direction of a description, without the five carton numbers at its end (they have another scale)."""
    p = v[..., :1536] if v.shape[-1] == WIDTH else v
    return p / (np.linalg.norm(p, axis=-1, keepdims=True) + 1e-9)


# --- from and to the database -----------------------------------------------------------------------

ANSWERED = """
select l.id::text as label, l.subject_id::text as subject, l.value as yes, m.started_at as at, l.created_at as answered_at,
       coalesce(q.reason = 'audit', false) as audit,
       (select v.camera_id::text from wi.movement_view v where v.movement_id = m.id order by v.score desc limit 1) as camera,
       (select string_agg(v.features, ''::bytea order by v.started_at, v.id) from wi.movement_view v where v.movement_id = m.id) as views
  from wi.label_fact l join wi.movement m on m.id = l.subject_id left join wi.question q on q.id = l.question_id
 where l.task = 'carry' and l.replaced_by is null order by m.started_at, m.id"""


def answered(db: Database | Tx) -> Dataset:
    """Everything people have answered about movements, each on its fixed side."""
    examples = [Example(r["label"], r["subject"], r["yes"], r["at"], r["camera"], unpack(r["views"]), audit=r["audit"], answered_at=r["answered_at"]) for r in db.all(ANSWERED) if r["views"]]
    known = {r["subject"]: r["split"] for r in db.all(
        """select distinct on (l.subject_id) l.subject_id::text as subject, i.split::text as split from wi.dataset_item i join wi.label_fact l on l.id = i.label_id
             join wi.dataset d on d.id = i.dataset_id where d.task = 'carry' and i.split <> 'duplicate' order by l.subject_id, d.version""")}
    place(examples, known)
    drop_doubles(examples)
    return Dataset(examples)


def freeze(tx: Tx, task: str, data: Dataset) -> dict[str, Any]:
    """Writes down exactly which answers a model was made from."""
    n = data.count()
    version = (tx.value("select max(version) from wi.dataset where task = %s", (task,)) or 0) + 1
    row = tx.insert("dataset", {"task": task, "version": version, "train": n["train"], "exam": n["exam"], "duplicates": n["duplicates"]})
    tx.connection.cursor().executemany("insert into wi.dataset_item (dataset_id, label_id, split) values (%s, %s, %s)", [(row["id"], e.label, e.split) for e in data.examples])
    return row
