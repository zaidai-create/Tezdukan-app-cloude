"""The learning loop: from answers to a better model, without a technician.

    answers come in → enough new ones? → train a candidate → exam against the model in use
      → works silently beside it for a while → takes over → is watched, and goes back if it does worse

Every step can end with "not better: nothing changes", and every decision is written down with its
numbers. The file of an old model is never deleted, so going back is always possible."""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from ..config import Settings
from ..db import Database, Row, Tx
from ..vision.carry import Head
from .data import Dataset, Example, answered, freeze, unpack
from .gate import NEEDS, Needs, chance, judge, keeps_recall, make, measure, movement_scores, thresholds
from .head import log_loss
from .models import Shelf, digest, file_of

log = logging.getLogger("wi.learning")


@dataclass(frozen=True)
class Steps:
    first: int = 20  # new answers before anything is trained
    share: float = 0.10  # … and at least this share of what the last model learned from
    each: int = 8  # "yes" and "no" answers needed to learn at all
    silent: int = 10  # answers during which a new model only works beside the old one
    silent_days: int = 14  # a quiet warehouse does not have to wait for ever
    watch: Needs = field(default_factory=lambda: Needs(exam=12, each=3, luck=0.05))  # going back needs less proof than going forward


class Keeper:
    """What both learners share: which model is in use, and writing down every decision."""

    task: str

    def __init__(self, db: Database, s: Settings):
        self.db, self.s = db, s
        self.shelf = Shelf(db, s)

    def model(self, status: str) -> Row | None:
        return self.db.one("select * from wi.model where task = %s and status = %s", (self.task, status))

    def before(self, active: Row) -> Row | None:
        """The model that the one in use has replaced."""
        return self.db.one(
            """select m.* from wi.model_decision d join wi.model m on m.id = d.against_id
                where d.task = %s and d.model_id = %s and d.decision = 'promoted' and m.status = 'retired' order by d.id desc limit 1""", (self.task, active["id"]))

    def next_version(self, tx: Tx) -> int:
        return (tx.value("select max(version) from wi.model where task = %s", (self.task,)) or 0) + 1

    def switch(self, tx: Tx, old: Row, new: Row) -> None:
        tx.run("update wi.model set status = 'retired', retired_at = now() where id = %s", (old["id"],))
        tx.run("update wi.model set status = 'active', activated_at = now(), retired_at = null where id = %s", (new["id"],))
        tx.call("event_from_machine", "system", "model_changed", "model", new["id"], {"task": self.task, "version": new["version"]}, {})
        tx.run("select pg_notify('wi_live', %s)", (json.dumps({"kind": "model"}),))

    def decide(self, tx: Tx, decision: str, reason: str, numbers: Row, model: Row | None = None, against: Row | None = None) -> None:
        tx.insert("model_decision", {"task": self.task, "decision": decision, "reason": reason, "numbers": numbers, "model_id": model and model["id"], "against_id": against and against["id"]}, "id")

    def note_once_a_day(self, decision: str, reason: str, numbers: Row, model: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            if not tx.value("select exists (select 1 from wi.model_decision where task = %s and decision = %s and reason = %s and at > %s - interval '20 hours')", (self.task, decision, reason, now)):
                self.decide(tx, decision, reason, numbers, model)

    def paused(self) -> bool:
        site = self.db.one("select settings from wi.site")
        return bool(site and (site["settings"] or {}).get("learning") == "off")

    def used(self, model: Row, splits: Sequence[str] = ("train", "exam", "duplicate")) -> set[str]:
        """What this model was made from or judged on: movements or pictures, by id."""
        if model["dataset_id"] is None:
            return set()
        return {r["id"] for r in self.db.all("select l.subject_id::text as id from wi.dataset_item i join wi.label_fact l on l.id = i.label_id where i.dataset_id = %s and i.split = any(%s::wi.split[])", (model["dataset_id"], list(splits)))}

    def new_labels(self, labels: Sequence[str]) -> tuple[list[str], int]:
        """Which answers came after the last training, and how many that training used."""
        last = self.db.one("select id from wi.dataset where task = %s order by version desc limit 1", (self.task,))
        used = {str(r["label_id"]) for r in self.db.all("select label_id from wi.dataset_item where dataset_id = %s", (last["id"],))} if last else set()
        return [k for k in labels if k not in used], len(used)


class Learner(Keeper):
    """Learns what carrying looks like here. Takes seconds, so it may run at any time of the day."""

    task = "carry"

    def __init__(self, db: Database, s: Settings, steps: Steps | None = None, needs: Needs = NEEDS):
        super().__init__(db, s)
        self.steps, self.needs = steps or Steps(), needs

    # --- one round ---------------------------------------------------------------------------------

    def check(self, now: dt.datetime | None = None) -> list[str]:
        """Looks at the answers and takes whatever step is due. Safe to run at any time."""
        now = now or dt.datetime.now(dt.UTC)
        active = self.model("active")
        factory = self.shelf.factory_head()
        if active is None or factory is None:
            return []
        data = answered(self.db)
        done: list[str] = []
        silent = self.model("shadow")
        if not self.paused():
            if silent:
                if step := self._end_silence(data, active, silent, now):
                    done.append(step)
            elif step := self._watch(data, active):
                done.append(step)
            if self.model("shadow") is None and (step := self._train(data, self.model("active") or active, factory, now)):
                done.append(step)
        active = self.model("active") or active
        if self._trust(data, active):
            done.append("trust")
        if done:
            self.rescore(now)
        return done

    def _train(self, data: Dataset, active: Row, factory: Head, now: dt.datetime) -> str | None:
        labels, used = self.new_labels([e.label for e in data.examples])
        fresh = [e for e in data.examples if e.label in set(labels)]
        needed = max(self.steps.first, math.ceil(self.steps.share * used))
        drift = self._drift(active, fresh)
        if drift:
            needed = self.steps.first // 2
        train, exam = data.side("train"), data.side("exam")
        yes, no = sum(e.yes for e in train), sum(not e.yes for e in train)
        numbers: Row = {"new": len(fresh), "needed": needed, "yes": yes, "no": no, "exam": len(exam)}
        if len(fresh) < needed or min(yes, no) < self.steps.each:
            self.note_once_a_day("not_yet", "waiting_for_answers" if len(fresh) < needed else "one_sided", numbers, active, now)
            return None
        old = self._head(active)
        anchors = self.shelf.anchors()
        new, strength, crossed = make(train, factory, anchors)
        truth = [e.yes for e in exam]
        if len(exam) >= self.needs.exam and min(sum(truth), len(truth) - sum(truth)) >= self.needs.each:
            how, judged = "exam", exam
            verdict = judge(truth, [e.camera for e in exam], movement_scores(old, exam), movement_scores(new, exam), self.needs)
        else:
            # Not enough for an exam yet. Every answer is judged by a model that learned without it.
            how, judged = "cross_check", [*train, *exam]
            verdict = judge([e.yes for e in judged], [e.camera for e in judged], movement_scores(old, judged), np.r_[crossed, movement_scores(new, exam)], self.needs)
        remembers, before, after = keeps_recall(old, new, anchors, self.needs)
        if verdict.better and not remembers:
            verdict.better, verdict.reason = False, "forgets"
        numbers |= verdict.numbers | {"how": how, "judged_on": len(judged), "factory_recall": [round(before, 3), round(after, 3)], "strength": strength, "drift": drift, "duplicates": data.count()["duplicates"]}
        with self.db.tx() as tx:
            frozen = freeze(tx, "carry", data)
            key = str(uuid.uuid4())
            folder = Path("models") / "carry" / key
            path = self.s.folder(str(folder))
            new.save(file_of(path, "carry"), {"dataset": frozen["version"]})
            np.savez_compressed(path / "checked.npz", label=np.array([e.label for e in train]), score=crossed)
            limits = thresholds([e.yes for e in [*train, *exam]], np.r_[crossed, movement_scores(new, exam)], self.needs)
            state = "shadow" if verdict.better else "rejected"
            row = tx.insert("model", {
                "id": key, "task": "carry", "version": self.next_version(tx), "status": state, "origin": "site", "path": str(folder),
                "sha256": digest(file_of(path, "carry")), "parent_id": active["id"], "dataset_id": frozen["id"], "settings": limits, "metrics": {"how": how, **verdict.numbers},
            })
            self.decide(tx, state, verdict.reason, numbers, row, active)
        log.info("carry model %s: %s (%s)", row["version"], state, verdict.reason)
        return state

    def _end_silence(self, data: Dataset, active: Row, silent: Row, now: dt.datetime) -> str | None:
        """The candidate has worked beside the model in use. Compare both on answers given since then."""
        old, new = self._head(active), self._head(silent)
        self._shadow_scores(silent, new)
        fresh = self._unseen(data, silent)
        old_enough = now - silent["created_at"] > dt.timedelta(days=self.steps.silent_days)
        if len(fresh) < self.steps.silent and not old_enough:
            return None
        truth = np.array([e.yes for e in fresh], bool)
        numbers: Row = {"answers": len(fresh)}
        worse = False
        if len(fresh):
            a, b = movement_scores(old, fresh), movement_scores(new, fresh)
            gain = log_loss(truth, a) - log_loss(truth, b)
            wrong_a, wrong_b = int(((a >= 0.5) != truth).sum()), int(((b >= 0.5) != truth).sum())
            numbers |= {"old": measure(truth, a), "new": measure(truth, b), "wrong": [wrong_a, wrong_b]}
            # It already proved that it is better. Here it only has to show that nothing is broken.
            worse = chance(-gain) <= 0.15 or wrong_b >= wrong_a + 2
        with self.db.tx() as tx:
            if worse:
                tx.run("update wi.model set status = 'rejected' where id = %s", (silent["id"],))
                self.decide(tx, "rejected", "worse_in_practice", numbers, silent, active)
                return "rejected"
            # From where on it may decide without a person is part of what is decided here, so it is written down here.
            numbers["limits"] = {k: silent["settings"].get(k) for k in ("yes", "no")}
            self.switch(tx, active, silent)
            self.decide(tx, "promoted", "confirmed", numbers, silent, active)
        return "promoted"

    def _watch(self, data: Dataset, active: Row) -> str | None:
        """After taking over: would the earlier model have done better on what came since?"""
        if active["origin"] == "factory":
            return None
        before = self.before(active)
        if before is None:
            return None
        fresh = [e for e in self._unseen(data, active) if e.answered_at and active["activated_at"] and e.answered_at > active["activated_at"]]
        if not fresh:
            return None
        verdict = judge([e.yes for e in fresh], [e.camera for e in fresh], movement_scores(self._head(active), fresh), movement_scores(self._head(before), fresh), self.steps.watch)
        if not verdict.better:
            return None
        with self.db.tx() as tx:
            self.switch(tx, active, before)
            self.decide(tx, "rolled_back", "earlier_better", verdict.numbers, before, active)
        log.warning("carry model %s did worse in use; version %s is back", active["version"], before["version"])
        return "rolled_back"

    # --- how much it may decide alone ----------------------------------------------------------------

    def _trust(self, data: Dataset, active: Row) -> bool:
        """More answers can prove more: from which score on may the model decide without a person?"""
        checked: dict[str, float] = {}
        file = self.shelf.folder(active["path"]) / "checked.npz"
        if active["origin"] == "site" and file.exists():
            with np.load(file, allow_pickle=False) as f:
                checked = dict(zip(f["label"].tolist(), f["score"].tolist(), strict=True))
        learned = self.used(active, ("train",))
        known = [e for e in data.examples if e.split != "duplicate" and (e.label in checked or e.subject not in learned)]
        if not known:
            return False
        head = self._head(active)
        fresh = movement_scores(head, known)
        p = np.array([checked.get(e.label, s) for e, s in zip(known, fresh, strict=True)])
        limits = thresholds([e.yes for e in known], p, self.needs)
        now = {k: active["settings"].get(k) for k in ("yes", "no")}
        if all(_close(now[k], limits[k]) for k in limits):
            return False
        with self.db.tx() as tx:
            tx.run("update wi.model set settings = settings || %s where id = %s", (_json(limits), active["id"]))
            more = sum((limits[k] is not None) - (now[k] is not None) for k in limits) >= 0
            self.decide(tx, "kept", "may_decide_more" if more else "must_ask_more", {"from": now, "to": limits, "answers": len(known)}, active)
        return True

    def rescore(self, now: dt.datetime | None = None, days: int = 7) -> int:
        """After a change: look again at recent movements that no person has answered."""
        now = now or dt.datetime.now(dt.UTC)
        active = self.model("active")
        if active is None:
            return 0
        head, yes, no = self._head(active), active["settings"].get("yes"), active["settings"].get("no")
        changed = 0
        with self.db.tx() as tx:
            for r in tx.all("""select m.id, m.verdict::text as verdict, (select string_agg(v.features, ''::bytea) from wi.movement_view v where v.movement_id = m.id) as views
                                 from wi.movement m where m.verdict in ('pending', 'auto_yes', 'auto_no') and m.started_at > %s for update of m""", (now - dt.timedelta(days=days),)):
                if not r["views"]:
                    continue
                score = float(np.max(head(unpack(r["views"]))))
                verdict = "auto_yes" if yes is not None and score >= yes else "auto_no" if no is not None and score <= no else "pending"
                tx.run("update wi.movement set score = %s, model_id = %s, verdict = %s where id = %s", (score, active["id"], verdict, r["id"]))
                if verdict != r["verdict"]:
                    changed += 1
                    tx.call("job_add", "match_movement", {"movement": str(r["id"])}, f"match_movement {r['id']}")
            # What the model can decide now does not need a person any more, except for blind checks.
            tx.run("""update wi.question q set withdrawn_at = %s from wi.movement m where q.kind = 'is_movement' and q.subject_id = m.id and q.answer is null and q.withdrawn_at is null
                         and q.reason in ('unsure', 'new_kind') and m.verdict in ('auto_yes', 'auto_no')""", (now,))
        return changed

    # --- helpers ---------------------------------------------------------------------------------------

    def _head(self, model: Row) -> Head:
        return Head.load(file_of(self.shelf.folder(model["path"]), "carry"))

    def _unseen(self, data: Dataset, model: Row) -> list[Example]:
        """Answers given after this model was made."""
        used = self.used(model)
        return [e for e in data.examples if e.subject not in used and e.split != "duplicate"]

    def _drift(self, active: Row, fresh: Sequence[Example]) -> bool:
        """Is the model wrong much more often lately than it was in its exam? New goods, new lights, a moved camera."""
        expected = ((active["metrics"] or {}).get("new") or {}).get("right")
        total = ((active["metrics"] or {}).get("new") or {}).get("answers")
        if not expected or not total or len(fresh) < 10:
            return False
        recent = sorted(fresh, key=lambda e: e.answered_at or e.at)[-30:]
        p = movement_scores(self._head(active), recent)
        wrong = float(((p >= 0.5) != np.array([e.yes for e in recent])).mean())
        usual = 1 - expected / total
        return wrong > usual + 2 * math.sqrt(max(usual * (1 - usual), 0.02) / len(recent))

    def _shadow_scores(self, silent: Row, head: Head) -> None:
        with self.db.tx() as tx:
            for r in tx.all("""select m.id, (select string_agg(v.features, ''::bytea) from wi.movement_view v where v.movement_id = m.id) as views from wi.movement m
                                where m.created_at > %s and not exists (select 1 from wi.shadow_score s where s.model_id = %s and s.movement_id = m.id) limit 3000""", (silent["created_at"], silent["id"])):
                if r["views"]:
                    tx.insert("shadow_score", {"model_id": silent["id"], "movement_id": r["id"], "score": float(np.max(head(unpack(r["views"]))))}, "model_id")


def _close(a: float | None, b: float | None) -> bool:
    return (a is None) == (b is None) and (a is None or b is None or abs(a - b) < 0.02)


def _json(value: Any) -> Any:
    from psycopg.types.json import Jsonb

    return Jsonb(value)
