"""The live picture and the living floor plan."""

from __future__ import annotations

import os
import time

import pytest

from wi.config import Settings
from wi.vision.now import Person, Plan, Scene, pack, places, unpack, want, wanted


def person(n, x, y, carry=0.0, height=0.4, zone=None):
    return Person(n, (0.4, 0.5, 0.5, 0.5 + height), carry, zone, None if x is None else (x, y))


def test_a_picture_and_its_boxes_travel_together():
    scene = Scene(1000.5, [person(3, 1, 1, 0.876)], [(0.91234, 0.1, 0.2, 0.3, 0.4)])
    view, jpeg = unpack(pack(scene.view(), b"\xff\xd8jpeg"))
    assert jpeg == b"\xff\xd8jpeg"
    assert view == {"at": 1000.5, "people": [{"id": 3, "box": [0.4, 0.5, 0.5, 0.9], "carry": 0.88}], "cartons": [[0.91, 0.1, 0.2, 0.3, 0.4]]}


def test_two_cameras_see_one_person_as_one_dot():
    plan = Plan()
    dots = plan.update({"a": Scene(10, [person(1, 4.0, 2.0, 0.2, 0.5)]), "b": Scene(10, [person(7, 4.8, 2.0, 0.9, 0.5), person(8, 9.0, 2.0)])}, 10)
    assert len(dots) == 2
    one = min(dots, key=lambda d: d.x)
    assert one.x == pytest.approx(4.4) and one.carry == 0.9, "one camera saw the carton, the other only a back"


def test_two_people_side_by_side_in_one_camera_stay_two():
    assert len(Plan().update({"a": Scene(5, [person(1, 4, 2), person(2, 4.5, 2)])}, 5)) == 2


def test_the_number_stays_when_somebody_walks_into_the_next_view():
    plan, numbers = Plan(), set()
    for i in range(60):  # 1.2 m a second through three views, each with its own track numbers
        at, x = 100 + i * 0.2, i * 0.24
        scenes = {}
        if x < 6:
            scenes["a"] = Scene(at, [person(1, x, 3)])
        if 5 < x < 11:
            scenes["b"] = Scene(at, [person(40, x + 0.5, 3.3)])
        if x > 10.5:
            scenes["c"] = Scene(at, [person(9, x - 0.4, 2.8)])
        dots = plan.update(scenes, at)
        assert len(dots) == 1, (i, dots)
        numbers.add(dots[0].id)
    assert len(numbers) == 1


def test_old_pictures_and_gone_people_disappear():
    plan = Plan()
    scene = {"a": Scene(10, [person(1, 1, 1)])}
    assert len(plan.update(scene, 10)) == 1
    assert len(plan.update(scene, 11.8)) == 1, "a short gap is not the end"
    assert plan.update(scene, 14) == []


def test_cameras_without_a_plan_still_say_how_many_and_where():
    scenes = {"a": Scene(10, [person(1, None, None, 0.9, zone="gate"), person(2, None, None, 0.1, zone="gate")]), "b": Scene(10, [person(5, None, None, 0.1, zone="gate")])}
    assert places(scenes, 10) == [{"zone": "gate", "people": 2, "carry": 1}]
    assert Plan().update(scenes, 10) == []


def test_a_camera_is_wanted_while_somebody_looks(tmp_path):
    assert not wanted(tmp_path, "x")
    want(tmp_path, "x")
    assert wanted(tmp_path, "x")
    old = time.time() - 30
    os.utime(tmp_path / "x.want", (old, old))
    assert not wanted(tmp_path, "x")


def test_the_short_recording_lives_in_memory(tmp_path):
    s = Settings(_env_file=None, data=tmp_path / "disk", memory=tmp_path / "memory")
    assert s.quick("ring") == tmp_path / "memory" / "ring" and s.quick("ring").stat().st_mode & 0o777 == 0o700
    assert 0 < s.ring_room() < 0.3 * os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    assert Settings(_env_file=None, data=tmp_path / "disk").quick("ring") == tmp_path / "disk" / "ring"
