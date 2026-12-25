"""From boxes to carries, places, doorway crossings and joined sights. No model is needed here: the
tests feed made-up boxes and scores, so every rule can be checked exactly."""

from __future__ import annotations

import math
from types import SimpleNamespace

import numpy as np
import pytest

from wi.vision.carry import WIDTH, CarryFinder, CarryRules, Head, near_cartons
from wi.vision.detector import Detection, without_doubles
from wi.vision.fuse import Fuser
from wi.vision.geometry import Floor, inside, iou, square_crop
from wi.vision.motion import MotionGate
from wi.vision.tracker import Tracker
from wi.vision.watch import Camera, Presence, Sight, Watcher
from wi.vision.zones import View

W, H = 704, 396


def person(x, y=300, h=100, score=0.9):
    """A person whose feet are at (x, y)."""
    return Detection("person", score, (x - h * 0.2, y - h, x + h * 0.2, y))


# --- geometry ------------------------------------------------------------------------------------


def test_points_and_boxes():
    square = [(0, 0), (1, 0), (1, 1), (0, 1)]
    assert inside((0.5, 0.5), square)
    assert not inside((1.5, 0.5), square)
    assert iou((0, 0, 2, 2), (1, 0, 3, 2)) == pytest.approx(1 / 3)


def test_the_floor_plan_puts_a_foot_in_the_right_place():
    # A camera 3 m up, tilted 35 degrees down: project known floor points and get them back.
    def seen(x, y, tilt=math.radians(35), f=0.8, height=3.0):
        depth = y * math.cos(tilt) + height * math.sin(tilt)
        down = height * math.cos(tilt) - y * math.sin(tilt)
        return 0.5 + f * x / depth, 0.5 + f * 16 / 9 * down / depth

    pairs = [(*seen(x, y), x, y) for x, y in ((-2, 2), (2, 2), (-3, 7), (3, 7), (0, 4))]
    floor = Floor(pairs)
    assert floor.error < 0.02
    x, y = floor.at(seen(1.2, 5.5))
    assert (x, y) == (pytest.approx(1.2, abs=0.05), pytest.approx(5.5, abs=0.05))
    with pytest.raises(ValueError, match="one line"):
        Floor([(0, 0, 0, 0), (0.1, 0.1, 1, 1), (0.2, 0.2, 2, 2), (0.3, 0.3, 3, 3)])


def test_a_crop_at_the_edge_keeps_its_scale():
    picture = np.zeros((100, 200, 3), np.uint8)
    picture[40:60, 0:20] = 255
    crop = square_crop(picture, (0, 40, 20, 60), 2.0, 40)
    assert crop.shape == (40, 40, 3)
    assert crop[20, 20].min() == 255
    assert crop[2, 20].max() == 0


def test_double_boxes_are_removed():
    a, b, c = Detection("carton", 0.9, (0, 0, 10, 10)), Detection("carton", 0.6, (1, 0, 11, 10)), Detection("person", 0.5, (0, 0, 10, 10))
    assert without_doubles([a, b, c]) == [a, c]


# --- following people ----------------------------------------------------------------------------


def test_two_people_who_cross_keep_their_numbers():
    tracker, ids = Tracker(), []
    for i in range(20):
        a, b = person(100 + 20 * i, 300), person(500 - 20 * i, 330)
        seen, _ = tracker.update([a, b], i / 5)
        ids.append({t.id: float((t.box[0] + t.box[2]) / 2) for t in seen})
    assert set(ids[0]) == set(ids[-1])
    first, last = ids[0], ids[-1]
    left = min(first, key=first.get)
    assert last[left] == max(last.values()), "the one who came from the left is now on the right"


def test_a_short_gap_does_not_end_a_track_but_a_long_one_does():
    tracker = Tracker()
    for i in range(5):
        tracker.update([person(100 + 10 * i)], i / 5)
    _, ended = tracker.update([], 1.6)
    assert ended == []
    seen, _ = tracker.update([person(180)], 1.9)
    assert [t.id for t in seen] == [1]
    _, ended = tracker.update([], 4.0)
    assert [t.id for t in ended] == [1]
    assert len(ended[0].path) == 6


def test_a_single_wrong_box_never_becomes_a_person():
    tracker = Tracker()
    tracker.update([person(100)], 0)
    _, ended = tracker.update([], 5)
    assert ended == []


def test_a_quiet_picture_needs_no_detector_and_a_moving_one_does():
    gate = MotionGate()
    rng = np.random.default_rng(0)
    still = np.full((H, W, 3), 100, np.uint8)
    noise = lambda: np.clip(still + rng.normal(0, 3, still.shape), 0, 255).astype(np.uint8)  # noqa: E731
    awake = [gate(noise(), i / 5) for i in range(60)]
    assert not any(awake[25:])
    moving = noise()
    moving[200:300, 300:340] = 30
    assert gate(moving, 12.1)
    assert gate(noise(), 13.5), "stays awake for a moment"


# --- carrying ------------------------------------------------------------------------------------


def carries(probabilities, speed=20.0, rules=None):
    tracker, finder, out = Tracker(), CarryFinder(rules), []
    for i, p in enumerate(probabilities):
        at = i * 0.4
        seen, _ = tracker.update([person(50 + speed * i)], at)
        for t in seen:
            finder.look(t, p, np.full(WIDTH, p, np.float32), at)
            out += finder.settled(t, at)
    for t in tracker.finish():
        out += finder.finished(t)
    return out


def test_a_carry_is_cut_out_of_a_longer_walk():
    [c] = carries([0.05] * 6 + [0.9] * 10 + [0.05] * 6)
    assert c.start == pytest.approx(6 * 0.4, abs=0.45)
    assert c.end == pytest.approx(15 * 0.4, abs=0.45)
    assert c.score > 0.8
    assert not c.began_carrying
    assert not c.ended_carrying
    assert 6 * 0.4 <= c.best.at <= 15 * 0.4
    assert c.features.mean() == pytest.approx(0.9, abs=0.05)


def test_one_lucky_look_is_not_a_carry():
    assert carries([0.05] * 6 + [0.95] + [0.05] * 6) == []


def test_a_short_doubt_does_not_split_a_carry():
    assert len(carries([0.9] * 6 + [0.2, 0.2] + [0.9] * 6)) == 1


def test_a_carton_lifted_where_it_stands_is_seen_too():
    [c] = carries([0.05] * 5 + [0.9] * 14 + [0.05] * 5, speed=0.3)
    assert c.end - c.start == pytest.approx(5.6, abs=0.5)
    assert carries([0.9] * 14, speed=0.3, rules=CarryRules(least_travel=0.6)) == []  # a site can switch that off


def test_leaving_the_picture_while_carrying_is_noted():
    [c] = carries([0.05] * 5 + [0.9] * 8)
    assert c.ended_carrying
    assert not c.began_carrying


def test_a_carry_is_reported_soon_even_when_the_person_stays():
    tracker, finder, done = Tracker(), CarryFinder(), None
    for i in range(60):
        at = i * 0.4
        seen, _ = tracker.update([person(50 + 10 * i)], at)
        finder.look(seen[0], 0.9 if 5 <= i < 15 else 0.05, np.zeros(WIDTH), at)
        if finder.settled(seen[0], at):
            done = at
            break
    assert done == pytest.approx(15 * 0.4 + 2.8, abs=0.8)


def test_what_the_carton_detector_adds():
    p = (100, 100, 140, 200)
    held = near_cartons(p, [(0.8, 135, 130, 165, 155)])
    assert held[0] == pytest.approx(0.8)
    assert held[1] == pytest.approx(0.30)
    assert near_cartons(p, [(0.8, 400, 130, 430, 155)]).sum() == 0, "a carton far away"
    assert near_cartons(p, [(0.8, 60, 60, 260, 260)]).sum() == 0, "a whole stack behind the person"


def test_the_learned_part_survives_saving(tmp_path):
    rng = np.random.default_rng(0)
    head = Head(rng.normal(size=8).astype("f4"), np.ones(8, "f4"), rng.normal(size=8).astype("f4"), 0.3)
    head.save(tmp_path / "head.npz", {"note": "test"})
    x = rng.normal(size=(5, 8)).astype("f4")
    assert np.allclose(head(x), Head.load(tmp_path / "head.npz")(x))


# --- places and the doorway ----------------------------------------------------------------------

DOOR = {"a": [0.3, 0.5], "b": [0.7, 0.5], "inside": [0.5, 0.9]}
RACK = [[0.0, 0.5], [0.5, 0.5], [0.5, 1.0], [0.0, 1.0]]
TABLE = [[0.1, 0.6], [0.3, 0.6], [0.3, 0.8], [0.1, 0.8]]


def test_the_smaller_place_wins():
    view = View([("rack", RACK), ("table", TABLE)])
    assert view.zone_at((0.2, 0.7)) == "table"
    assert view.zone_at((0.45, 0.9)) == "rack"
    assert view.zone_at((0.9, 0.9)) is None


@pytest.mark.parametrize(("ys", "expected"), [
    ([0.3, 0.4, 0.6, 0.8], "in"),
    ([0.8, 0.6, 0.45, 0.3], "out"),
    ([0.8, 0.6, 0.51, 0.6, 0.8], None),  # came to the door and went back
    ([0.8, 0.45, 0.8], "in"),  # stepped out and back in: the last crossing counts
    ([0.49, 0.51, 0.49], None),  # stands on the line
])
def test_crossing_the_doorway(ys, expected):
    assert View(gate=DOOR).crossing([standing(0.5, y) for y in ys]) == expected


def standing(x, y, wide=0.04, tall=0.2):
    return (x - wide / 2, y - tall, x + wide / 2, y)


def test_walking_past_the_door_is_not_a_crossing():
    assert View(gate=DOOR).crossing([standing(0.95, y) for y in (0.2, 0.4, 0.6, 0.8)]) is None


def test_somebody_close_to_the_camera_who_only_moves_an_arm_does_not_cross():
    across = View(gate={"a": [0.5, 0], "b": [0.5, 1], "inside": [0.9, 0.5]})
    arm = [0.47, 0.53, 0.46, 0.535, 0.48]
    assert across.crossing([standing(x, 1.0, wide=0.4, tall=0.9) for x in arm]) is None
    assert across.crossing([standing(x, 0.8) for x in arm]) == "out", "far away the same distance is a step"
    assert across.crossing([standing(x, 1.0, wide=0.4, tall=0.9) for x in (0.3, 0.42, 0.58, 0.7)]) == "in"


# --- several cameras -----------------------------------------------------------------------------


def sight(camera, start, end, path=None, floor=None, score=0.8, **more):
    n = 8
    times = np.linspace(start, end, n)
    a, b = path or ((0.2, 0.6), (0.6, 0.6))
    track = [[t, x - 0.02, y - 0.3, x + 0.02, y, score] for t, x, y in zip(times, np.linspace(a[0], b[0], n), np.linspace(a[1], b[1], n), strict=True)]
    if floor:
        floor = [(t, x, y) for t, x, y in zip(times, np.linspace(floor[0][0], floor[1][0], n), np.linspace(floor[0][1], floor[1][1], n), strict=True)]
    return Sight(camera, start, end, score, track, np.zeros(WIDTH), (start + end) / 2, floor=floor, **more)


def cams():
    whole = [[0, 0], [1, 0], [1, 1], [0, 1]]
    return {n: Camera(n, n, "", "", view=View([("hall", whole)])) for n in "abc"}


def join(*sights):
    fuser = Fuser(cams())
    for s in sights:
        fuser.add(s)
    return sorted(len(h.sights) for h in fuser.open)


def test_two_cameras_that_see_one_carry_make_one_movement():
    assert join(sight("a", 0, 5, floor=((0, 0), (5, 0))), sight("b", 1, 6, floor=((1.3, 0.4), (6, 0.5)))) == [2]


def test_two_people_far_apart_stay_two_movements():
    assert join(sight("a", 0, 5, floor=((0, 0), (5, 0))), sight("b", 0, 5, floor=((0, 8), (5, 8)))) == [1, 1]


def test_a_hand_over_between_cameras():
    first = sight("a", 0, 5, floor=((0, 0), (5, 0)))
    assert join(first, sight("b", 8, 12, floor=((9, 0), (14, 0)))) == [2]
    assert join(first, sight("b", 6, 10, floor=((15, 0), (20, 0)))) == [1, 1], "nobody runs that fast"


def test_without_a_floor_plan_only_a_shared_place_joins():
    a = sight("a", 0, 5, from_zone="gate", to_zone="hall")
    assert join(a, sight("b", 1, 5, from_zone="hall", to_zone="hall")) == [2]
    assert join(a, sight("b", 1, 5, from_zone="rack", to_zone="rack")) == [1, 1]


def test_an_unclear_case_is_not_guessed():
    fuser = Fuser(cams())
    fuser.add(sight("a", 0, 5, path=((0.1, 0.6), (0.3, 0.6)), from_zone="hall", to_zone="hall"))
    fuser.add(sight("a", 0, 5, path=((0.8, 0.9), (0.6, 0.9)), from_zone="hall", to_zone="hall"))
    fuser.add(sight("b", 0, 5, from_zone="hall", to_zone="hall"))
    assert sorted(len(h.sights) for h in fuser.open) == [1, 1, 1]


def test_one_camera_that_lost_the_person_behind_a_rack():
    a = sight("a", 0, 4, path=((0.1, 0.6), (0.4, 0.6)), ended_carrying=True)
    assert join(a, sight("a", 5.5, 9, path=((0.45, 0.6), (0.8, 0.6)), began_carrying=True)) == [2]
    assert join(a, sight("a", 5.5, 9, path=((0.95, 0.6), (0.8, 0.6)), began_carrying=True)) == [1, 1]
    assert join(a, sight("a", 5.5, 9, path=((0.45, 0.6), (0.8, 0.6)))) == [1, 1], "the second one began without a carton"


def test_a_movement_waits_for_other_cameras_and_takes_late_ones():
    fuser = Fuser(cams())
    fuser.add(sight("a", 0, 5, floor=((0, 0), (5, 0)), from_zone="gate", to_zone="hall", direction="in"))
    assert fuser.ready(now=8) == []
    assert fuser.ready(now=16, carrying={"b": 3}) == [], "another camera is still watching a carry from that time"
    [h] = fuser.ready(now=16)
    h.saved, h.movement = 1, "m1"
    assert fuser.ready(now=17) == []
    fuser.add(sight("b", 2, 18, floor=((2, 0), (9, 0)), from_zone="hall", to_zone="rack", score=0.6))
    [again] = fuser.ready(now=60)
    assert again.movement == "m1"
    assert again.summary() == {"direction": "in", "from_zone": "gate", "to_zone": "rack"}
    assert (again.start, again.end, again.score) == (0, 18, 0.8)


def test_a_camera_that_stands_alone_reports_at_once():
    whole = [[0, 0], [1, 0], [1, 1], [0, 1]]
    fuser = Fuser({"door": Camera("door", "", "", "", view=View([("gate", whole)])), "hall": Camera("hall", "", "", "", view=View([("hall", whole)]))})
    fuser.add(sight("door", 0, 5, direction="out", ended_carrying=True))
    assert fuser.ready(now=5.1) == []
    [h] = fuser.ready(now=5.5, carrying={"door": 4, "hall": 4})
    h.saved, h.movement = 1, "m1"
    # The same camera finds the person again two seconds later: still the same movement.
    fuser.add(sight("door", 6.5, 9, path=((0.6, 0.6), (0.9, 0.6)), began_carrying=True))
    [again] = fuser.ready(now=9.5)
    assert again.movement == "m1" and again.end == 9


# --- the whole watcher with a pretend model --------------------------------------------------------


class Eyes:
    """Stands in for the detector: a person walks in from the left and carries between 2 s and 8 s."""

    def __init__(self):
        self.at = 0.0

    def __call__(self, picture, threshold):
        x = 40 + 45 * self.at
        out = [person(x)] if x < W - 20 else []
        if out and 2 <= self.at <= 8:
            out.append(Detection("carton", 0.8, (x + 5, 240, x + 35, 262)))
        return out


class Describe:
    def person(self, crops):
        return np.zeros((len(crops), WIDTH - 5), np.float32)


def test_the_watcher_from_pictures_to_a_movement():
    from wi.vision.watch import Models

    eyes = Eyes()
    weights = np.zeros(WIDTH, np.float32)
    weights[-5] = 8.0  # the pretend head looks only at the carton near the person
    models = Models(eyes, Describe(), Head(np.zeros(WIDTH, "f4"), np.ones(WIDTH, "f4"), weights, -3.0))
    view = View([("hall", [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]), ("rack", [[0.5, 0], [1, 0], [1, 1], [0.5, 1]])])
    floor = Floor([(0, 0, 0, 0), (1, 0, 10, 0), (1, 1, 10, 6), (0, 1, 0, 6)])
    watcher = Watcher(Camera("cam", "Cam", "", "", view=view, floor=floor), models)
    rng, out = np.random.default_rng(0), []
    for i in range(200):
        eyes.at = i / 5
        out += watcher.step(rng.integers(90, 110, (H, W, 3), np.uint8), eyes.at)
    [s] = [o for o in out if isinstance(o, Sight)]
    assert (s.from_zone, s.to_zone, s.direction) == ("hall", "rack", None)
    assert s.start == pytest.approx(2, abs=0.7)
    assert s.end == pytest.approx(8, abs=0.7)
    assert 0.9 < s.score <= 1
    assert s.floor[0][1] == pytest.approx(10 * (40 + 45 * s.track[0][0]) / W, abs=0.1)
    places = {(p.zone, p.people) for p in out if isinstance(p, Presence)}
    assert places == {("hall", 1), ("rack", 1)}
    assert watcher.people == 0


def test_a_passing_at_the_door_is_shown_at_once():
    """The screen must not wait until the carry is over and written down."""
    from wi.vision.watch import SHOW_PASSING_S, Models

    eyes, weights = Eyes(), np.zeros(WIDTH, np.float32)
    weights[-5] = 8.0
    line = View(gate={"a": [0.45, 0], "b": [0.45, 1], "inside": [0.9, 0.5]})
    watcher = Watcher(Camera("cam", "Cam", "", "", view=line), Models(eyes, Describe(), Head(np.zeros(WIDTH, "f4"), np.ones(WIDTH, "f4"), weights, -3.0)))
    rng, first, last, sights = np.random.default_rng(0), None, None, []
    for i in range(200):
        eyes.at = i / 5
        sights += [s for s in watcher.step(rng.integers(90, 110, (H, W, 3), np.uint8), eyes.at) if isinstance(s, Sight)]
        if passed := watcher.scene.view().get("passed"):
            first, last = first or (eyes.at, passed), eyes.at
    at, [p] = first
    assert p["way"] == "in" and p["carry"] > 0.9
    assert at == pytest.approx((0.47 * W - 40) / 45, abs=0.3), "in the very picture in which the line was crossed"
    assert last - at == pytest.approx(SHOW_PASSING_S, abs=0.3)
    assert [s.direction for s in sights] == ["in"], "and the movement that is written down says the same"


@pytest.mark.parametrize(("line", "expected"), [(0.62, "in"), (0.76, None)])
def test_a_carton_hidden_by_the_back_still_goes_through_the_door(line, expected):
    """Somebody who walks away covers the carton. The line comes 0.8 s after it was last seen, or 3 s: then it was put down."""
    from wi.vision.watch import Models

    eyes, weights = Eyes(), np.zeros(WIDTH, np.float32)
    weights[-5] = 8.0
    view = View(gate={"a": [line, 0], "b": [line, 1], "inside": [0.98, 0.5]})
    watcher = Watcher(Camera("cam", "Cam", "", "", view=view), Models(eyes, Describe(), Head(np.zeros(WIDTH, "f4"), np.ones(WIDTH, "f4"), weights, -3.0)))
    rng, sights = np.random.default_rng(0), []
    for i in range(200):
        eyes.at = i / 5
        sights += [s for s in watcher.step(rng.integers(90, 110, (H, W, 3), np.uint8), eyes.at) if isinstance(s, Sight)]
    assert [s.direction for s in sights] == [expected]


def test_the_door_without_a_line_is_judged_by_its_place():
    from wi.vision.carry import Carry, Look

    camera = Camera("cam", "Cam", "", "", view=View([("gate", RACK)]), gate_zones=frozenset({"gate"}))
    never = Head(np.zeros(WIDTH, np.float32), np.ones(WIDTH, np.float32), np.zeros(WIDTH, np.float32), 0.0)
    watcher = Watcher(camera, models=SimpleNamespace(head=never))
    look = Look(0, 0.9, np.zeros(WIDTH), (0, 0, 1, 1))
    path = [(i / 5, 60 + 40 * i, 200, 100 + 40 * i, 300, 0.9) for i in range(12)]
    rules = CarryRules()
    assert rules.high > rules.low
    assert watcher._sight(Carry(1, 0, 2, 0.9, [look] * 5, path, False, True), W, H).direction == "in"
    assert watcher._sight(Carry(1, 0, 2, 0.9, [look] * 5, path, False, False), W, H).direction is None
    assert watcher._sight(Carry(1, 0, 2, 0.9, [look] * 5, path[::-1], True, False), W, H).direction == "out"
