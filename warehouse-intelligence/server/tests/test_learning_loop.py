"""The learning loop in a made-up warehouse where the truth is known: who is asked, what becomes
training data, and that a new model takes over only when it is really better."""

from __future__ import annotations

import datetime as dt
import random
import uuid
from itertools import pairwise
from types import SimpleNamespace

import numpy as np
import pytest

from wi.config import Settings
from wi.learning import ask, gate
from wi.learning.data import NEAR, Dataset, Example, answered, drop_doubles, place
from wi.learning.head import at_least
from wi.learning.loop import Learner, Steps
from wi.learning.models import register_factory
from wi.vision.carry import WIDTH, Head

NOW = dt.datetime(2026, 12, 2, 7, 0, tzinfo=dt.UTC)  # a Wednesday, noon in Karachi


def nature(seed=1):
    """What carrying looks like here (`site`), and what the factory believed it looks like (`shop`).
    What the factory goes by is only a weak hint in this warehouse: right about two times in three."""
    rng = np.random.default_rng(seed)
    site, shop = (v / np.linalg.norm(v) for v in rng.normal(size=(2, WIDTH)))
    return SimpleNamespace(rng=rng, site=site, shop=shop)


def look(n, real, views=1):
    """The description of one happening, as each camera sees it."""
    sign = 1 if real else -1
    base = n.rng.normal(size=WIDTH) * 0.03 + n.site * sign * abs(n.rng.normal(0.6, 0.25)) + n.shop * (0.2 * sign + n.rng.normal(0, 0.5))
    return np.stack([base + n.rng.normal(size=WIDTH) * 0.004 for _ in range(views)]).astype(np.float32)


def head(direction, sharp=6.0):
    return Head(np.zeros(WIDTH, np.float32), np.ones(WIDTH, np.float32), (direction * sharp).astype(np.float32), 0.0)


def example(n, real, at=NOW, camera="a", split="train", **more):
    key = str(uuid.UUID(int=n.rng.integers(0, 2**63)))
    return Example(key, key, real, at, camera, look(n, real, **more), split)


# --- pure rules --------------------------------------------------------------------------------------


def test_every_answer_has_one_side_for_ever():
    n = nature()
    many = [example(n, i % 2 == 0, NOW + dt.timedelta(minutes=30 * i)) for i in range(400)]
    place(many, {})
    first = {e.subject: e.split for e in many}
    assert sum(s == "exam" for s in first.values()) == 80  # one in five
    more = [example(n, True, NOW + dt.timedelta(minutes=30 * i + 11)) for i in range(400, 600)]
    known = dict(first)
    place([*many, *more], known)
    assert {e.subject: e.split for e in many} == first


@pytest.mark.parametrize("seed", range(5))
def test_the_exam_is_never_too_short_or_one_sided(seed):
    n = nature(seed)
    many = [example(n, i % 4 == 0, NOW + dt.timedelta(hours=i)) for i in range(40)]
    place(many, {})
    exam = [e for e in many if e.split == "exam"]
    assert len(exam) == 8 and sum(e.yes for e in exam) == 2
    # Answers that come later fill up both sides in the same proportion.
    known = {e.subject: e.split for e in many}
    many += [example(n, i % 4 == 0, NOW + dt.timedelta(hours=i)) for i in range(40, 100)]
    place(many, known)
    assert sum(e.split == "exam" for e in many) == 20 and all(e.split == known[e.subject] for e in many[:40])


def test_a_day_without_a_pause_still_has_both_sides():
    n = nature()
    many = [example(n, True, NOW + dt.timedelta(minutes=2 * i)) for i in range(240)]
    place(many, {})
    assert 0.1 < np.mean([e.split == "exam" for e in many]) < 0.3
    changes = sum(a.split != b.split for a, b in pairwise(many))
    assert changes < 15  # whole moments, not single movements


def test_one_busy_moment_is_never_on_both_sides():
    n = nature()
    many = [example(n, True, NOW + dt.timedelta(hours=i // 6, seconds=20 * (i % 6))) for i in range(300)]
    place(many, {})
    for i in range(0, 300, 6):
        assert len({e.split for e in many[i : i + 6]}) == 1
    # A late neighbour follows the one that is already used, also when it happened earlier.
    before = example(n, False, many[0].at - NEAR / 2)
    place([before, many[0]], {many[0].subject: "exam"})
    assert before.split == "exam"


def test_repeats_teach_nothing_new():
    n = nature()
    a = example(n, True)
    same = Example("x", "x", True, NOW + dt.timedelta(days=3), "a", a.views + 1e-5, "train")
    other = example(n, True, NOW + dt.timedelta(days=3))
    opposite = Example("y", "y", False, NOW + dt.timedelta(days=3), "a", a.views + 1e-5, "train")
    in_exam = [Example(k, k, True, NOW + dt.timedelta(days=d), "a", a.views, "exam") for k, d in (("p", 0.001), ("q", 1), ("r", 1.001), ("s", 2))]
    drop_doubles([a, same, other, opposite, *in_exam])
    assert (a.split, same.split, other.split, opposite.split) == ("train", "duplicate", "train", "train")
    # Seen in the lesson a minute before; daily routine, which counts every day; the same moment again.
    assert [e.split for e in in_exam] == ["duplicate", "exam", "duplicate", "exam"]


def scores(truth, wrong, rng, sure=0.8):
    p = np.where(truth, sure, 1 - sure).astype(float)
    p[rng.choice(len(truth), wrong, replace=False)] = 0.0
    flipped = p == 0.0
    p[flipped] = np.where(truth[flipped], 1 - sure, sure)
    return p


def test_a_new_model_has_to_prove_itself():
    rng = np.random.default_rng(0)
    truth = np.arange(60) % 2 == 0
    good, bad = scores(truth, 3, rng), scores(truth, 18, rng)
    cameras = ["a"] * 60
    assert gate.judge(truth, cameras, bad, good).better
    assert gate.judge(truth, cameras, good, bad).reason == "not_better"
    assert gate.judge(truth, cameras, good, good).reason == "not_better"
    assert gate.judge(truth[:12], cameras[:12], bad[:12], good[:12]).reason == "too_few"
    assert gate.judge(np.ones(60, bool), cameras, bad, good).reason == "too_few"  # only one kind of answer
    nearly = good.copy()
    nearly[0] = 0.75
    assert gate.judge(truth, cameras, nearly, good).reason == "too_small"
    lucky = good.copy()
    lucky[np.flatnonzero((good > 0.5) == truth)[:2]] = 0.5 - 0.45 * (2 * truth[np.flatnonzero((good > 0.5) == truth)[:2]] - 1)
    assert gate.judge(truth, cameras, lucky, good).reason == "maybe_luck"  # two answers are not a proof


def test_better_on_average_but_worse_on_one_camera_is_refused():
    truth = np.arange(60) % 2 == 0
    old, new = np.where(truth, 0.7, 0.3), np.where(truth, 0.97, 0.03)
    new[:10] = np.where(truth[:10], 0.4, 0.6)
    old[10:40] = np.where(truth[10:40], 0.4, 0.6)
    result = gate.judge(truth, ["gate"] * 10 + ["hall"] * 50, old, new)
    assert result.reason == "worse_camera" and result.numbers["worse_cameras"] == {"gate": [0, 10]}


def test_the_model_decides_alone_only_where_answers_prove_it():
    rng = np.random.default_rng(1)
    truth = rng.random(400) < 0.5
    p = np.clip(np.where(truth, 0.8, 0.2) + rng.normal(0, 0.12, 400), 0.001, 0.999)
    few = gate.thresholds(truth[:20], p[:20])
    assert few == {"yes": None, "no": None}  # 20 right out of 20 is not proof of 95 %
    many = gate.thresholds(truth, p)
    assert 0.5 <= many["yes"] < 0.75 and 0.25 < many["no"] <= 0.5
    for side, chosen, right in (("yes", p >= many["yes"], truth), ("no", p <= many["no"], ~truth)):
        assert at_least(int(right[chosen].sum()), int(chosen.sum())) >= 0.95, side
    assert gate.thresholds(truth, rng.random(400)) == {"yes": None, "no": None}
    # Nearly always right far from the middle, guessing close to it: the limit stays above the guesses.
    truth = np.r_[np.ones(300, bool), np.arange(40) % 2 == 0]
    p = np.r_[np.linspace(0.9, 0.99, 300), np.linspace(0.5, 0.6, 40)]
    assert gate.thresholds(truth, p)["yes"] >= 0.59


def test_a_model_that_forgets_is_noticed():
    n = nature()
    x = np.concatenate([look(n, True) for _ in range(40)] + [look(n, False) for _ in range(40)])
    anchors = (x, np.r_[np.ones(40), np.zeros(40)])
    never = Head(np.zeros(WIDTH, np.float32), np.ones(WIDTH, np.float32), np.zeros(WIDTH, np.float32), -5.0)
    assert gate.keeps_recall(head(n.site), head(n.site), anchors)[0]
    assert not gate.keeps_recall(head(n.site), never, anchors)[0]


def test_a_carton_is_asked_about_in_a_part_of_the_picture():
    crowd = [["carton", 0.9, 0.02 + 0.03 * i, 0.05, 0.045 + 0.03 * i, 0.1] for i in range(30)]
    doubtful = [["carton", 0.45, 0.6 + 0.07 * i, 0.7, 0.65 + 0.07 * i, 0.8] for i in range(4)]
    region = ask._part_to_ask(crowd + doubtful)
    assert all(ask._shared(b[2:], region) > 0.95 for b in doubtful)
    again = ask._part_to_ask(crowd + doubtful, [region])
    assert again and not any(ask._shared(b[2:], again) > 0.95 for b in doubtful)  # now the others
    assert ask._part_to_ask([]) is None


# --- the whole loop on a real database ---------------------------------------------------------------


@pytest.fixture
def site(world, tmp_path):
    n = nature(4)
    models = tmp_path / "models" / "carry"
    models.mkdir(parents=True)
    head(n.shop).save(models / "head.npz")
    x = np.concatenate([look(n, i % 2 == 0) for i in range(80)])
    np.savez(models / "anchors.npz", x=x.astype(np.float16), y=(np.arange(80) % 2 == 0).astype(float))
    s = Settings(data=tmp_path / "data", models=tmp_path / "models", _env_file=None)
    register_factory(world.admin, s)
    world.cameras = [str(world.app.insert("camera", {"name": name, "main_url": "x", "sub_url": "y"})["id"]) for name in ("Gate", "Hall")]
    world.n, world.s = n, s
    world.app.run("update wi.site set work_start = '00:00', work_end = '00:00', work_days = '{1,2,3,4,5,6,7}'")
    return world


def active(w):
    return w.worker.one("select * from wi.model where task = 'carry' and status = 'active'")


def happen(w, real, at=None, picture="ready", views=1, features=None, **more):
    """A movement as the camera process writes it, scored by the model in use."""
    m = active(w)
    at = at or NOW
    x = features if features is not None else look(w.n, real, views)
    use = Head.load(w.s.models / "carry" / "head.npz") if m["origin"] == "factory" else Head.load(w.s.data / m["path"] / "head.npz")
    score = float(np.max(use(x)))
    with w.worker.tx() as tx:
        row = tx.insert("movement", {"started_at": at, "ended_at": at + dt.timedelta(seconds=5), "score": score, "model_id": m["id"], "direction": "inside", "match_state": "not_needed", **more})
        for i in range(len(x)):
            snap = tx.insert("evidence", {"kind": "snapshot", "state": picture, "camera_id": w.cameras[i], "path": "x.jpg", "mime": "image/jpeg"})
            tx.insert("movement_view", {"movement_id": row["id"], "camera_id": w.cameras[i], "started_at": at, "ended_at": at + dt.timedelta(seconds=5), "score": score, "features": x[i].astype(np.float16).tobytes(), "snapshot_id": snap["id"]})
    return str(row["id"])


def tell(w, movement, real):
    w.app.call("movement_review", w.owner, movement, "yes" if real else "no")


def day(w, start, count, wrong=0.0):
    """Many happenings, half an hour apart, all answered by the owner."""
    for i in range(count):
        real = bool(w.n.rng.random() < 0.5)
        tell(w, happen(w, real, start + dt.timedelta(minutes=30 * i)), real if w.n.rng.random() >= wrong else not real)


def decisions(w):
    return [(d["decision"], d["reason"]) for d in w.worker.all("select decision, reason from wi.model_decision order by id")]


def test_learning_takes_over_step_by_step(site):
    w = site
    learner = Learner(w.worker, w.s, Steps(silent=8))
    assert learner.check(NOW) == []
    day(w, NOW - dt.timedelta(days=20), 12)
    assert learner.check(NOW) == []
    assert decisions(w) == [("not_yet", "waiting_for_answers")]
    learner.check(NOW)
    assert len(decisions(w)) == 1  # said once a day, not every minute

    day(w, NOW - dt.timedelta(days=15), 90)
    unanswered = [happen(w, True, NOW - dt.timedelta(minutes=40 * i)) for i in range(10)]
    assert "shadow" in learner.check(NOW)
    factory = active(w)
    assert factory["origin"] == "factory"  # still in use: the new one only watches
    silent = w.worker.one("select * from wi.model where status = 'shadow'")
    items = w.worker.all("select l.subject_id::text as id from wi.dataset_item i join wi.label_fact l on l.id = i.label_id")
    assert len(items) == 102 and not {i["id"] for i in items} & set(unanswered)

    day(w, NOW - dt.timedelta(days=6), 12)
    assert "promoted" in learner.check(NOW)
    now = active(w)
    assert now["id"] == silent["id"] and now["parent_id"] == factory["id"]
    assert w.worker.value("select count(*) from wi.shadow_score") > 0
    assert w.app.value("select count(*) from wi.event where kind = 'model_changed'") == 1
    # The new model has looked at what nobody answered, and nobody's answer was touched.
    assert {str(r["model_id"]) for r in w.worker.all("select model_id from wi.movement where id = any(%s::uuid[])", (unanswered,))} == {str(now["id"])}
    assert w.worker.value("select count(*) from wi.movement where verdict in ('yes', 'no')") == 114
    numbers = w.worker.value("select numbers from wi.model_decision where decision = 'shadow'")
    assert numbers["new"]["right"] > numbers["old"]["right"] and numbers["how"] in ("exam", "cross_check")


def _same(a, b):
    return all((a.get(k) is None) == (b.get(k) is None) and (a.get(k) is None or abs(a[k] - b[k]) < 1e-6) for k in ("yes", "no"))


def test_it_may_decide_alone_only_after_enough_answers(site):
    w = site
    learner = Learner(w.worker, w.s, Steps(silent=8))
    day(w, NOW - dt.timedelta(days=30), 200)
    learner.check(NOW)
    day(w, NOW - dt.timedelta(days=20), 60)
    learner.check(NOW)
    limits = active(w)["settings"]
    assert limits["yes"] is not None and limits["no"] is not None and limits["no"] < limits["yes"]
    # Wherever that right came from, with the new model or later, it is written down with its limits.
    told = [n.get("limits") or n.get("to") or {} for n in (d["numbers"] for d in w.worker.all("select numbers from wi.model_decision where decision in ('promoted', 'kept') order by id"))]
    assert told and _same(told[-1], limits)
    # Wrong answers from a changed warehouse take that right away again.
    for i in range(60):
        real = i % 2 == 0
        x = look(w.n, not real)  # now everything looks like its opposite
        tell(w, happen(w, real, NOW - dt.timedelta(minutes=35 * i), features=x), real)
    learner._trust(answered(w.worker), active(w))
    after = active(w)["settings"]
    assert after["yes"] is None or after["yes"] > limits["yes"] or after["no"] is None


def test_no_change_without_a_gain(site):
    w = site
    head(w.n.site, 8).save(w.s.models / "carry" / "head.npz")  # the factory model already knows this place
    w.admin.run("update wi.model set sha256 = '\\x01'")
    learner = Learner(w.worker, w.s)
    day(w, NOW - dt.timedelta(days=20), 60)
    assert "rejected" in learner.check(NOW)
    assert active(w)["origin"] == "factory"
    assert decisions(w)[-1][1] in ("not_better", "maybe_luck", "too_small") or decisions(w)[-1][0] == "kept"


def test_a_model_that_does_worse_in_use_is_taken_back(site):
    w = site
    learner = Learner(w.worker, w.s, Steps(silent=8, first=1000))
    old = active(w)
    # A bad model that somehow got through: it believes the opposite.
    folder = w.s.folder("models/carry/bad")
    head(-w.n.site).save(folder / "head.npz")
    with w.worker.tx() as tx:
        bad = tx.insert("model", {"task": "carry", "version": 9, "status": "shadow", "origin": "site", "path": "models/carry/bad", "sha256": b"1", "parent_id": old["id"]})
        learner.switch(tx, old, bad)
        learner.decide(tx, "promoted", "confirmed", {}, bad, old)
    w.admin.run("update wi.model set activated_at = now() - interval '1 day' where id = %s", (bad["id"],))
    assert str(active(w)["id"]) == str(bad["id"])
    day(w, NOW - dt.timedelta(days=2), 14)
    assert "rolled_back" in learner.check(NOW)
    assert active(w)["id"] == old["id"]
    assert decisions(w)[-1] == ("rolled_back", "earlier_better") or ("rolled_back", "earlier_better") in decisions(w)


def test_a_silent_model_that_does_worse_never_takes_over(site):
    w = site
    learner = Learner(w.worker, w.s, Steps(silent=8, first=1000))
    old = active(w)
    folder = w.s.folder("models/carry/bad")
    head(-w.n.site).save(folder / "head.npz")
    w.worker.insert("model", {"task": "carry", "version": 9, "status": "shadow", "origin": "site", "path": "models/carry/bad", "sha256": b"1", "parent_id": old["id"]})
    day(w, NOW - dt.timedelta(days=2), 10)
    assert "rejected" in learner.check(NOW)
    assert active(w)["id"] == old["id"] and ("rejected", "worse_in_practice") in decisions(w)


def test_the_owner_can_stop_learning(site):
    w = site
    w.app.run("""update wi.site set settings = settings || '{"learning": "off"}'""")
    day(w, NOW - dt.timedelta(days=20), 90)
    Learner(w.worker, w.s).check(NOW)
    assert not w.worker.value("select count(*) from wi.dataset") and active(w)["origin"] == "factory"


def test_a_changed_answer_replaces_the_old_one(site):
    w = site
    m = happen(w, True)
    tell(w, m, True)
    tell(w, m, False)
    data = answered(w.worker)
    assert [e.yes for e in data.examples] == [False]


# --- who is asked -----------------------------------------------------------------------------------


def questions(w):
    return w.worker.all("select * from wi.question order by created_at, id")


def test_goods_at_the_gate_are_asked_about_at_once(site):
    w = site
    with w.worker.tx() as tx:
        out = happen(w, True, direction="out", match_state="unmatched")
        assert ask.about_movement(tx, out, NOW)
        assert ask.about_movement(tx, out, NOW) is None  # once
        assert ask.about_movement(tx, happen(w, True), NOW) is None  # carried about inside
        assert ask.about_movement(tx, happen(w, True, direction="out", match_state="matched"), NOW) is None
        assert ask.about_movement(tx, happen(w, True, direction="out", match_state="unmatched", picture="wanted"), NOW) is None  # nothing to show yet
        assert ask.about_movement(tx, happen(w, True, direction="out", match_state="unmatched", verdict="auto_yes"), NOW) is None
        assert ask.about_movement(tx, happen(w, True, after_hours=True), NOW)
    assert [q["reason"] for q in questions(w)] == ["important", "important"]


def test_important_questions_have_a_ceiling_too(site):
    w = site
    with w.worker.tx() as tx:
        for _ in range(45):
            ask.about_movement(tx, happen(w, True, direction="out", match_state="unmatched"), dt.datetime.now(dt.UTC))
    assert len(questions(w)) == 40


def test_the_day_has_a_budget(site):
    w = site
    now = dt.datetime.now(dt.UTC).replace(hour=18, minute=59)  # one minute before midnight in Karachi
    w.app.run("update wi.site set work_start = '08:00', work_end = '20:00'")
    for i in range(40):
        happen(w, i % 2 == 0, now - dt.timedelta(minutes=20 * i))
    for i in range(30):
        happen(w, i % 2 == 0, now - dt.timedelta(minutes=20 * i + 7), verdict="auto_yes")
    with w.worker.tx() as tx:
        first = ask.plan(tx, now, dice=random.Random(1))
        assert len(first) == 15 and ask.plan(tx, now) == []
    reasons = [q["reason"] for q in questions(w)]
    assert reasons.count("audit") == 2  # some of what the model decided alone is checked
    w.app.run("""update wi.site set settings = settings || '{"questions_per_day": 20}'""")
    with w.worker.tx() as tx:
        assert len(ask.plan(tx, now)) == 5


def test_nobody_is_asked_early_in_the_morning_about_everything(site):
    w = site
    w.app.run("update wi.site set work_start = '08:00', work_end = '20:00', timezone = 'UTC'")
    now = dt.datetime.now(dt.UTC).replace(hour=9, minute=0)
    for i in range(40):
        happen(w, True, now - dt.timedelta(minutes=i))
    with w.worker.tx() as tx:
        assert len(ask.plan(tx, now)) == 2  # one hour of twelve has passed


def test_different_things_are_asked_before_more_of_the_same():
    n = nature()
    kinds = [ask.unit(look(n, True)[0]) for _ in range(3)]
    waiting = [{"id": i, "look": ask.unit(kinds[i % 3 if i > 20 else 0] + n.rng.normal(size=1536) * 1e-4), "score": 0.5, "after_hours": False, "match_state": "not_needed", "direction": "inside"} for i in range(30)]
    picked = [m["id"] for m, _, _ in ask.choose(waiting, np.zeros((0, 1536)), 3)]
    assert {0 if i <= 20 or i % 3 == 0 else i % 3 for i in picked} == {0, 1, 2}


def test_unsure_ones_come_before_clear_ones():
    n = nature()
    waiting = [{"id": i, "look": ask.unit(look(n, True)[0]), "score": s, "after_hours": False, "match_state": "not_needed", "direction": "inside"} for i, s in enumerate((0.99, 0.02, 0.52, 0.97))]
    assert next(iter(ask.choose(waiting, np.zeros((0, 1536)), 1)))[0]["id"] == 2


def test_old_questions_are_taken_back(site):
    w = site
    with w.worker.tx() as tx:
        a, b, c = (happen(w, True, direction="out", match_state="unmatched") for _ in range(3))
        for m in (a, b, c):
            ask.about_movement(tx, m, NOW)
    w.app.call("movement_review", w.owner, b, "yes")
    w.admin.run("update wi.evidence set state = 'missing' where id = (select snapshot_id from wi.movement_view where movement_id = %s)", (c,))
    with w.worker.tx() as tx:
        assert ask.tidy(tx, dt.datetime.now(dt.UTC)) == 1
        assert ask.tidy(tx, dt.datetime.now(dt.UTC) + dt.timedelta(days=15)) == 1


def test_similar_ones_are_only_shown_never_answered(site):
    w = site
    x = look(w.n, True)
    first = happen(w, True, features=x)
    twin = happen(w, True, NOW + dt.timedelta(hours=1), features=x + 1e-4)
    happen(w, False, NOW + dt.timedelta(hours=2))
    with w.worker.tx() as tx:
        assert [str(m["id"]) for m in ask.similar(tx, first)] == [twin]
    tell(w, first, True)
    assert w.worker.value("select verdict::text from wi.movement where id = %s", (twin,)) == "pending"
    assert len(answered(w.worker).examples) == 1


def test_a_picture_question_covers_only_what_was_shown(site):
    w = site
    boxes = [["carton", 0.5, 0.1 + 0.07 * i, 0.5, 0.15 + 0.07 * i, 0.6] for i in range(4)] + [["carton", 0.9, 0.9, 0.05, 0.98, 0.12]]
    look_ = w.n.rng.normal(size=768).astype(np.float16).tobytes()
    f = w.worker.insert("frame", {"camera_id": w.cameras[0], "at": NOW, "path": "f.jpg", "width": 1000, "height": 600, "boxes": boxes, "features": look_})
    with w.worker.tx() as tx:
        key = ask.about_frame(tx, f["id"], dt.datetime.now(dt.UTC))
    assert key
    region = w.app.value("select region from wi.frame where id = %s", (f["id"],))
    w.app.call("frame_fix", w.owner, f["id"], [["carton", 0.1, 0.5, 0.17, 0.61]])
    after = w.app.value("select boxes from wi.frame where id = %s", (f["id"],))
    assert ["carton", 1, 0.1, 0.5, 0.17, 0.61] in after and boxes[-1] in after and len(after) == 2 + sum(ask._shared(b[2:], region) < 0.5 for b in boxes[:4])
    with w.worker.tx() as tx:  # the same shelf again: nothing new to learn
        g = tx.insert("frame", {"camera_id": w.cameras[0], "at": NOW, "path": "g.jpg", "width": 1000, "height": 600, "boxes": [b for b in boxes if ask._shared(b[2:], region) > 0.95], "features": look_})
        assert ask.about_frame(tx, g["id"], dt.datetime.now(dt.UTC)) is None


def test_empty_data_is_fine(world):
    assert Dataset().count() == {"train": 0, "exam": 0, "duplicates": 0, "yes": 0, "no": 0}
    assert answered(world.worker).examples == []
    with world.worker.tx() as tx:
        assert ask.plan(tx, NOW) == [] and ask.tidy(tx, NOW) == 0
