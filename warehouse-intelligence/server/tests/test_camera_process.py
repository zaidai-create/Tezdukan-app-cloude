"""The whole camera process against a pretend recorder: from RTSP video to a movement in the database
with its pictures, clip, carton label and badge. A simple colour finder stands in for the model, so
the result is known exactly."""

from __future__ import annotations

import json
import subprocess
import time

import cv2
import numpy as np
import pytest

from wi.config import Settings
from wi.core.labels import BADGE, CARTON, tag_picture
from wi.demo.recorder import Channel, Film, Recorder
from wi.vision import service
from wi.vision.carry import WIDTH, Head
from wi.vision.detector import Detection
from wi.vision.embed import PERSON, WHOLE
from wi.vision.now import unpack, want
from wi.vision.stream import size_of
from wi.vision.watch import Models

W, H, FPS, SECONDS = 1280, 720, 15, 16
PERSON_COLOUR, CARTON_COLOUR = (200, 40, 200), (40, 160, 220)


def film(folder, tag: int, badge: int) -> dict[str, Film]:
    """Somebody walks in, takes a labelled carton at 3.5 s, puts it down at 10 s and leaves at 13 s."""
    rng = np.random.default_rng(3)
    floor = np.full((H, W, 3), 95, np.uint8)
    for _ in range(80):
        x, y = rng.integers(0, W - 90), rng.integers(0, H - 60)
        cv2.rectangle(floor, (int(x), int(y)), (int(x + rng.integers(20, 90)), int(y + rng.integers(15, 60))), [int(v) for v in rng.integers(60, 130, 3)], -1)
    label = cv2.cvtColor(tag_picture(CARTON, tag, 90), cv2.COLOR_GRAY2BGR)
    name = cv2.cvtColor(tag_picture(BADGE, badge, 60), cv2.COLOR_GRAY2BGR)
    # A real camera is never perfectly still: four noisy versions of the empty room take turns.
    rooms = [np.clip(floor.astype(np.int16) + rng.integers(-3, 4, (H, W, 1)), 0, 255).astype(np.uint8) for _ in range(4)]
    out = folder / "main.mp4"
    encoder = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-g", "30", "-bf", "0",
                                "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", str(out)], stdin=subprocess.PIPE)
    for i in range(FPS * SECONDS):
        t = i / FPS
        picture = rooms[i % 4].copy()
        x = int(40 + 78 * t)
        if t < 13:
            picture[300:640, x : x + 130] = PERSON_COLOUR
            h, w = name.shape[:2]
            picture[320 : 320 + h, x + 35 : x + 35 + w] = name
            if 3.5 <= t < 10:
                picture[430:560, x + 60 : x + 210] = CARTON_COLOUR
                h, w = label.shape[:2]
                picture[445 : 445 + h, x + 80 : x + 80 + w] = label
        encoder.stdin.write(picture.tobytes())
    encoder.stdin.close()
    assert encoder.wait() == 0
    sub = folder / "sub.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", out, "-vf", "scale=704:576", "-c:v", "libx264", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p", "-preset", "veryfast", sub], check=True)
    return {"main": Film.load([out]), "sub": Film.load([sub])}


class Colours:
    def __call__(self, picture, threshold):
        found = []
        for kind, colour in (("person", PERSON_COLOUR), ("carton", CARTON_COLOUR)):
            mask = (np.abs(picture.astype(np.int16) - colour).max(2) < 45).astype(np.uint8)
            if mask.sum() > 0.002 * mask.size:
                ys, xs = np.nonzero(cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)))
                if len(xs):
                    found.append(Detection(kind, 0.9, (float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max()))))
        return found

    in_tiles = lambda self, picture: self(picture, 0.4)  # noqa: E731


class Blank:
    def person(self, crops):
        return np.zeros((len(crops), PERSON), np.float32)

    def __call__(self, crops):
        return np.ones((len(crops), WHOLE), np.float32)


class OneModel:
    """Stands in for the model shelf."""

    def __init__(self, db, s):
        self.db, self.sure = db, {"yes": None, "no": None}

    def load(self, streams=1):
        weights = np.zeros(WIDTH, np.float32)
        weights[PERSON] = 8.0
        return Models(Colours(), Blank(), Head(np.zeros(WIDTH, "f4"), np.ones(WIDTH, "f4"), weights, -3.0))

    def refresh(self, models):
        return False


def wait_for(question, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if answer := question():
            return answer
        time.sleep(0.3)
    return None


@pytest.fixture
def running(world, tmp_path, monkeypatch):
    monkeypatch.setattr(service, "Shelf", OneModel)
    [code] = world.labels(1)
    carton = world.app.call("carton_label", world.owner, code, world.products["soap"], 48, world.zones["rack a"]) if world.app.call("stock_opening", world.owner, world.products["soap"], 48, 3, 0) else None
    world.app.call("person_save", world.owner, world.people["hand"], "Hand", "worker", None, "en", 17, True, None)
    films = film(tmp_path, carton["tag"], 17)
    nvr = Recorder([Channel("Door", films["main"], films["sub"])]).start()
    nvr.started = time.time() + 2
    base = f"rtsp://127.0.0.1:{nvr.rtsp_port}/cam/realmonitor?channel=1&subtype="
    camera = world.app.insert("camera", {"name": "Door", "channel": 1, "main_url": base + "0", "sub_url": base + "1", "is_gate": True, "read_tags": True,
                                         "gate_line": {"a": [0.45, 0.2], "b": [0.45, 1.0], "inside": [0.9, 0.8]}})
    for zone, x0, x1 in (("gate", 0.0, 0.45), ("rack b", 0.45, 1.0)):
        world.app.insert("camera_zone", {"camera_id": camera["id"], "zone_id": world.zones[zone], "shape": [[x0, 0], [x1, 0], [x1, 1], [x0, 1]]}, "camera_id")
    s = Settings(data=tmp_path / "data", nvr_user="viewer", nvr_password="view-only-1", nvr_http_port=nvr.http_port, detectors=2, scan_minutes=0.01, _env_file=None)
    vision = service.Vision(world.worker, s)
    vision.fuser.rules.wait_s = 3
    vision.start()
    [run] = vision.running.values()
    assert wait_for(lambda: run.watcher, 15), "the camera did not start"
    run.watcher.rules.away_s = vision.quiet_s = 1.5
    yield world, vision, nvr, camera, carton, s
    vision.stop()
    nvr.stop()


def test_from_video_to_a_movement_with_its_proof(running):
    world, _, _, camera, carton, s = running
    db = world.app

    def carried_live():
        """Somebody who watches the camera sees the box and "carrying" while it happens."""
        want(s.quick("live"), str(camera["id"]))
        file, plan = s.data / "live" / f"{camera['id']}.now", s.data / "live" / "floor.json"
        if not file.exists() or not plan.exists():
            return None
        view, _ = unpack(file.read_bytes())
        there = json.loads(plan.read_text())["places"]
        return [p for p in view["people"] if (p["carry"] or 0) > 0.5] and view["cartons"] and [p for p in there if p["carry"]]

    [there] = wait_for(carried_live, 40)
    assert there["people"] == 1 and there["zone"] in {world.zones["gate"], world.zones["rack b"]}
    movement = wait_for(lambda: db.one("select * from wi.movement where exists (select 1 from wi.job where kind = 'match_movement')"), 60)
    assert movement, "no movement was reported"
    assert movement["direction"] == "in", "the person walked through the door line"
    assert str(movement["from_zone_id"]) == world.zones["gate"]
    assert str(movement["to_zone_id"]) == world.zones["rack b"]
    assert 5 < (movement["ended_at"] - movement["started_at"]).total_seconds() < 8
    assert movement["verdict"] == "pending", "without proven thresholds nothing is decided alone"
    assert movement["carton_id"] == carton["id"], "the label on the carried carton was read"
    assert str(movement["person_id"]) == world.people["hand"], "from the badge"
    assert movement["person_from"] == "badge"

    view = db.one("select * from wi.movement_view")
    assert len(view["features"]) == WIDTH * 2
    assert 0 <= min(q[1] for q in view["track"]) <= max(q[3] for q in view["track"]) <= 1
    assert db.value("select state from wi.evidence where id = %s", (view["snapshot_id"],)) == "ready", "the picture is there before anybody is asked"
    assert wait_for(lambda: db.value("select state from wi.evidence where id = %s", (view["clip_id"],)) == "ready", 15), "the clip follows, because it shows three seconds more"
    proof = {r["kind"]: r for r in db.all("select * from wi.evidence where id in (%s, %s, %s)", (view["snapshot_id"], view["strip_id"], view["clip_id"]))}
    assert {p["state"] for p in proof.values()} == {"ready"}
    picture = cv2.imread(str(s.data / proof["snapshot"]["path"]))
    assert picture.shape == (H, W, 3)
    kinds = {d.kind for d in Colours()(picture, 0.3)}
    assert kinds == {"person", "carton"}, "the picture shows the carry itself"
    strip = cv2.imread(str(s.data / proof["filmstrip"]["path"]))
    assert strip.shape == (400, 5 * 300 + 4 * 6, 3)
    for i in range(5):
        assert Colours()(strip[:, i * 306 : i * 306 + 300], 0.3), f"part {i} of the strip shows nobody"
    width, height, _ = size_of(str(s.data / proof["clip"]["path"]), s)
    assert (width, height) == (1280, 720)

    seen = db.one("select * from wi.carton where id = %s", (carton["id"],))
    assert str(seen["seen_zone_id"]) in {world.zones["gate"], world.zones["rack b"]}
    assert str(seen["zone_id"]) == world.zones["rack a"], "what a person recorded stays as it is"
    here = wait_for(lambda: db.one("select * from wi.presence"), 15)
    assert (here["people"], here["person_id"]) == (1, None), "somebody was there; no name is guessed"
    assert db.value("select wi.event_chain_broken_at()") is None

    # What the owner's screen shows: the small picture with its boxes, and nobody on the plan any more.
    view, jpeg = unpack((s.data / "live" / f"{camera['id']}.now").read_bytes())
    assert view["size"] == [704, 396] and cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR).shape == (396, 704, 3)
    assert json.loads((s.data / "live" / "floor.json").read_text()).keys() == {"at", "people", "places"}

    # Nothing moves now: the camera counts what it sees, and a person asks for an older moment.
    assert wait_for(lambda: db.one("select * from wi.visible_count"), 30)
    assert db.one("select * from wi.frame")["width"] == W
    asked = db.insert("evidence", {"kind": "clip", "camera_id": camera["id"], "from_at": movement["started_at"], "to_at": movement["ended_at"]})
    ready = wait_for(lambda: db.one("select * from wi.evidence where id = %s and state <> 'wanted'", (asked["id"],)), 20)
    assert (ready["state"], ready["source"]) == ("ready", "live")


def test_a_phone_as_a_camera(world, tmp_path, monkeypatch):
    """The phone at the door sends one picture after the other. The rest is the same as with a camera on
    the wall, only quicker: it stands alone, so nothing has to wait for other cameras."""
    from wi.vision.album import Album, Arriving, read

    monkeypatch.setattr(service, "Shelf", OneModel)
    film(tmp_path, 7, 17)
    camera = world.app.insert("camera", {"name": "Phone", "kind": "device", "main_url": "device", "sub_url": "device", "key_hash": b"x" * 32, "is_gate": True,
                                         "gate_line": {"a": [0.45, 0.0], "b": [0.45, 1.0], "inside": [0.9, 0.5]}})
    key = str(camera["id"])
    s = Settings(data=tmp_path / "data", memory=tmp_path / "quick", scan_minutes=99, _env_file=None)
    vision = service.Vision(world.worker, s)
    vision.start()
    album, sent = Album(s.quick("ring") / key, s), {}
    try:
        video = cv2.VideoCapture(str(tmp_path / "main.mp4"))
        began = time.time() + 1.0
        for n in range(FPS * SECONDS):
            if not video.grab() or n % 2:  # seven or eight pictures a second
                continue
            ok, picture = video.retrieve()
            assert ok
            time.sleep(max(0.0, began + n / FPS - time.time()))
            sent[n / FPS] = time.time()
            album.add(cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes(), time.time())
            run = vision.running.get(key)
            if run and run.watcher and world.app.value("select count(*) from wi.movement"):
                break
        told = time.time()
        put_down = sent[min(sent, key=lambda t: abs(t - 10))]
        assert told - put_down < 5, "reported while the person is still there"
        movement = world.app.one("select * from wi.movement")
        assert movement["direction"] == "in"
        assert movement["ended_at"].timestamp() == pytest.approx(put_down, abs=0.8)
        view = wait_for(lambda: world.app.one("select * from wi.movement_view where (select state from wi.evidence where id = clip_id) = 'ready'"), 15)
        assert view, "the clip was cut from the pictures the phone sent"
        snapshot, clip = (world.app.one("select * from wi.evidence where id = %s", (view[k],)) for k in ("snapshot_id", "clip_id"))
        assert {d.kind for d in Colours()(read(s.data / snapshot["path"]), 0.3)} == {"person", "carton"}
        assert size_of(str(s.data / clip["path"]), s) == (W, H, 10.0)

        # The phone is turned. Its pictures have another shape now, and watching goes on.
        old, end, n = vision.running[key], time.time() + 12, 0
        assert isinstance(old.live, Arriving) and old.size == (704, 396)
        while time.time() < end and (vision.running[key] is old or not vision.running[key].watcher):
            n += 1
            album.add(cv2.imencode(".jpg", np.full((W, H, 3), 90 + n % 20, np.uint8))[1].tobytes(), time.time())
            time.sleep(0.1)
        assert vision.running[key].size == (396, 704) and vision.running[key].main_size == (H, W)
    finally:
        vision.stop()


def test_a_camera_that_goes_off_and_comes_back(running):
    world, _, nvr, _, _, _ = running
    db = world.app
    assert wait_for(lambda: db.one("select 1 from wi.camera_health where status = 'ok' and fps > 3"), 20)
    nvr.channels[0].online = False
    assert wait_for(lambda: db.one("select 1 from wi.camera_health where status = 'offline'"), 25)
    assert db.one("select * from wi.camera_gap where to_at is null")["status"] == "offline"
    assert db.one("select 1 from wi.event where kind = 'camera_stopped'")
    nvr.channels[0].online = True
    assert wait_for(lambda: db.one("select 1 from wi.camera_health where status = 'ok'"), 40)
    assert db.value("select count(*) from wi.camera_gap where to_at is null") == 0
    assert db.one("select 1 from wi.event where kind = 'camera_back'")


def test_old_moments_come_from_the_recorder(world, tmp_path):
    """The short ring no longer has it, the NVR does. Its clock is wrong and in another time zone."""
    from wi.vision.evidence import Recorder as Long

    films = film(tmp_path, 5, 1)
    nvr = Recorder([Channel("Door", films["main"], films["sub"])], clock_offset_s=5 * 3600 + 75).start()
    nvr.started = time.time() - 600 * SECONDS
    try:
        s = Settings(data=tmp_path / "data", nvr_user="viewer", nvr_password="view-only-1", nvr_http_port=nvr.http_port, _env_file=None)
        long = Long(f"rtsp://127.0.0.1:{nvr.rtsp_port}/cam/realmonitor?channel=1&subtype=0", s)
        assert long.clock_error() == pytest.approx(75, abs=2)
        at = nvr.started + 100 * SECONDS
        for works in (True, False):
            nvr.loadfile_works = works
            out = tmp_path / f"{works}.mp4"
            assert long.clip(at + 8, at + 11, out)
            video = cv2.VideoCapture(str(out))
            video.set(cv2.CAP_PROP_POS_MSEC, 1500)
            ok, picture = video.read()
            assert ok
            [box] = [d.box for d in Colours()(picture, 0.3) if d.kind == "person"]
            assert box[0] == pytest.approx(40 + 78 * 9.5, abs=160), "the asked moment, give or take two seconds"
    finally:
        nvr.stop()
