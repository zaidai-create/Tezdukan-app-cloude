"""Teaching the carton detector on site: only checked parts of pictures count, training waits for the
night, and a detector that is worse, lucky or forgetful is not used."""

from __future__ import annotations

import datetime as dt
import json

import cv2
import numpy as np
import pytest

from wi.config import Settings
from wi.learning.eyes import EyeLearner, EyeSteps, inside, mistakes, shots
from wi.vision.detector import Detection

NIGHT = dt.datetime(2026, 12, 2, 20, 0, tzinfo=dt.UTC)  # one in the morning in Karachi
NOON = dt.datetime(2026, 12, 2, 7, 0, tzinfo=dt.UTC)
CARTON, PERSON = (40, 160, 220), (200, 40, 200)


class Colours:
    """Finds painted cartons and people, with whatever weakness its folder describes."""

    def __init__(self, folder):
        self.weak = json.loads((folder / "weak.json").read_text())

    def __call__(self, picture, threshold):
        found = []
        for kind, colour in (("carton", CARTON), ("person", PERSON)):
            if kind in self.weak.get("blind", []):
                continue
            mask = (np.abs(picture.astype(int) - colour).max(2) < 60).astype(np.uint8)
            count, _, stats, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)))
            boxes = [stats[i, :4] for i in range(1, count) if stats[i, 4] > 60]
            for i, (x, y, w, h) in enumerate(sorted(map(tuple, boxes))):
                if kind == "carton" and self.weak.get("miss") and i % self.weak["miss"] == 0:
                    continue
                found.append(Detection(kind, 0.9, (float(x), float(y), float(x + w), float(y + h))))
        return found


class Eyes(EyeLearner):
    open = staticmethod(Colours)


def painted(path, boxes, colour=CARTON, w=960, h=540):
    picture = np.full((h, w, 3), 90, np.uint8)
    for x0, y0, x1, y1 in boxes:
        cv2.rectangle(picture, (int(x0 * w), int(y0 * h)), (int(x1 * w), int(y1 * h)), colour, -1)
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(path), picture)


@pytest.fixture
def hall(world, tmp_path):
    s = Settings(data=tmp_path / "data", models=tmp_path / "models", _env_file=None)
    shipped = tmp_path / "models" / "detector"
    replay = []
    for i in range(6):
        painted(shipped / "replay" / f"{i}.jpg", [(0.4, 0.2, 0.5, 0.8)], PERSON)
        replay.append({"image": f"{i}.jpg", "boxes": [["person", 0.4, 0.2, 0.5, 0.8]], "exam": i > 2})
    (shipped / "replay" / "replay.json").write_text(json.dumps(replay))
    (shipped / "weak.json").write_text('{"miss": 2}')
    (shipped / "weights.pth").write_bytes(b"full")
    world.admin.insert("model", {"task": "detector", "version": 1, "status": "active", "origin": "factory", "path": "factory:detector", "sha256": b"1"})
    world.camera = str(world.app.insert("camera", {"name": "Hall", "main_url": "x", "sub_url": "y"})["id"])
    world.app.run("update wi.site set work_start = '09:00', work_end = '20:00', work_days = '{1,2,3,4,5,6,7}'")
    world.s = s
    world.asked = []
    return world


def checked(w, many, start=NIGHT - dt.timedelta(days=20), answer="yes"):
    """Pictures of the shelf, each with one part that the owner has checked."""
    rng = np.random.default_rng(int(start.timestamp()) % 1000)
    for i in range(many):
        at = start + dt.timedelta(hours=3 * i)
        boxes = [[round(0.05 + 0.1 * k + rng.uniform(0, 0.02), 4), 0.3, round(0.12 + 0.1 * k, 4), 0.42] for k in range(9)]
        painted(w.s.data / f"frames/{at.timestamp():.0f}.jpg", boxes)
        # Outside the checked part the detector had marked nonsense.
        f = w.worker.insert("frame", {"camera_id": w.camera, "at": at, "path": f"frames/{at.timestamp():.0f}.jpg", "width": 960, "height": 540, "region": [0.0, 0.1, 0.5, 0.6],
                                      "boxes": [["carton", 0.9, *b] for b in boxes] + [["carton", 0.8, 0.7, 0.7, 0.9, 0.9]]})
        q = w.worker.insert("question", {"kind": "boxes_right", "subject_id": f["id"], "reason": "unsure", "priority": 1.0})
        w.app.call("question_answer", w.owner, q["id"], answer)


def training(w, weak):
    """Stands in for the real training and writes down what it was given."""
    def run(samples, start, out, **settings):
        w.asked.append((samples, start, settings))
        w.seen = [cv2.imread(s["image"]) for s in samples]
        (out / "weak.json").write_text(json.dumps(weak))
        (out / "model.onnx").write_bytes(b"new" + str(len(w.asked)).encode())
        return {"steps": settings["steps"]}

    return run


def active(w):
    return w.worker.one("select * from wi.model where task = 'detector' and status = 'active'")


def last(w):
    d = w.worker.one("select * from wi.model_decision where task = 'detector' order by id desc limit 1")
    return (d["decision"], d["reason"]), d["numbers"]


def test_boxes_are_cut_to_the_checked_part():
    whole, cut = inside([[0.1, 0.1, 0.2, 0.2], [0.45, 0.1, 0.55, 0.2], [0.8, 0.8, 0.9, 0.9]], (0.0, 0.0, 0.5, 0.5))
    assert np.allclose(whole, [[0.2, 0.2, 0.4, 0.4]]) and np.allclose(cut, [[0.9, 0.2, 1.0, 0.4]])


def test_mistakes_are_counted_one_to_one():
    truth = [[0, 0, 0.2, 0.2], [0.5, 0.5, 0.7, 0.7]]
    assert mistakes([(0.9, truth[0]), (0.8, truth[0]), (0.7, [0.8, 0.1, 0.9, 0.2])], truth) == (1, 1, 2)
    assert mistakes([(0.9, [0.8, 0.1, 0.9, 0.2])], [], unsure=[[0.75, 0.0, 1.0, 0.3]]) == (0, 0, 0)
    assert mistakes([], []) == (0, 0, 0)


def test_only_checked_parts_become_training_pictures(hall):
    w = hall
    checked(w, 3)
    checked(w, 2, NIGHT - dt.timedelta(days=5), answer="no")  # wrong marks, never corrected: nothing to learn from
    checked(w, 1, NIGHT - dt.timedelta(days=4), answer="unsure")
    found = shots(w.worker, w.s)
    assert len(found) == 3
    for x in found:
        assert len(x.boxes) == 4 and len(x.cut) == 1  # four whole cartons, one cut by the edge; the nonsense outside is not in it
        assert all(0 <= v <= 1 for b in x.boxes for v in b)
        assert x.picture(w.s).shape[:2] == (270, 480)


def test_a_better_detector_is_used_after_the_exam(hall):
    w = hall
    checked(w, 40)
    learner = Eyes(w.worker, w.s, train=training(w, {}))
    assert learner.check(NOON) is None and not w.asked  # at work: training waits for the night
    assert learner.check(NIGHT) == "promoted"
    samples, start, settings = w.asked[0]
    assert start.read_bytes() == b"full" and 40 <= settings["minutes"] <= 240
    own = [s for s in samples if "pictures" in s["image"]]
    exam = [x for x in shots(w.worker, w.s) if x.split == "exam"]
    assert len(own) + len(exam) == 40 and not {x.subject for x in exam} & {s["image"].split("/")[-1][:-4] for s in own}
    assert abs(sum(s["weight"] for s in own) - 0.6) < 1e-6 and len(samples) - len(own) == 3  # pictures with people are mixed in
    now = active(w)
    assert now["origin"] == "site" and now["metrics"]["old"]["missed"] > 0 and now["metrics"]["new"]["missed"] == 0
    assert last(w)[0] == ("promoted", "better")
    assert learner.check(NIGHT) is None  # nothing new was checked since


@pytest.mark.parametrize(("weak", "reason"), [({"miss": 2}, "not_better"), ({"blind": ["person"]}, "forgets"), ({"blind": ["carton"]}, "not_better")])
def test_a_worse_or_forgetful_detector_is_not_used(hall, weak, reason):
    w = hall
    checked(w, 40)
    assert Eyes(w.worker, w.s, train=training(w, weak)).check(NIGHT) == "rejected"
    assert last(w)[0] == ("rejected", reason) and active(w)["origin"] == "factory"


def test_a_few_pictures_are_not_enough(hall):
    w = hall
    checked(w, 10)
    assert Eyes(w.worker, w.s, train=training(w, {})).check(NIGHT) is None
    assert last(w)[0] == ("not_yet", "waiting_for_answers") and not w.asked


def test_without_the_training_packages_it_says_so(hall):
    w = hall
    checked(w, 40)
    assert Eyes(w.worker, w.s).check(NIGHT) is None
    assert last(w)[0] == ("not_yet", "no_training_packages")


def test_the_night_ends_before_the_first_worker_comes(hall):
    learner = Eyes(hall.worker, hall.s)
    site = hall.worker.one("select * from wi.site")
    four_in_the_morning = NIGHT + dt.timedelta(hours=3)
    assert learner.minutes_free(site, NOON) == 0
    assert learner.minutes_free(site, four_in_the_morning) == 5 * 60 - 20


def test_a_detector_that_does_worse_in_use_goes_back(hall):
    w = hall
    checked(w, 40)
    learner = Eyes(w.worker, w.s, train=training(w, {}))
    learner.check(NIGHT)
    new = active(w)
    # The lights were changed: from now on the new one misses half, the old one finds everything.
    (w.s.data / new["path"] / "weak.json").write_text('{"miss": 2}')
    (w.s.models / "detector" / "weak.json").write_text("{}")
    checked(w, 8, NIGHT + dt.timedelta(days=1))
    assert learner.check(NOON + dt.timedelta(days=3)) == "rolled_back"
    assert active(w)["origin"] == "factory" and last(w)[0] == ("rolled_back", "earlier_better")


def test_steps_have_sane_defaults():
    s = EyeSteps()
    assert s.shortest < s.longest and 0 < s.gain < 0.5
