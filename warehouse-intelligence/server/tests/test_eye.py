"""A phone, a laptop or a recording as a camera: who may send pictures, what is kept of them, and what the
screens get to see."""

from __future__ import annotations

import io
import subprocess
import threading
import time
import uuid

import cv2
import numpy as np
import pytest
from test_api_cameras import parts
from web import web

from wi.config import Settings
from wi.vision import now as live
from wi.vision.album import Album, Arriving, Player, newest_in, read
from wi.vision.stream import Stream, _tool, about, make_room, tool, understood


def shot(value=100, size=(640, 360)) -> bytes:
    picture = np.full((size[1], size[0], 3), value, np.uint8)
    cv2.circle(picture, (60 + value, 100), 30, (20, 200, 250), -1)
    return cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()


def config(tmp_path, **more):
    return Settings(data=tmp_path, _env_file=None, **more)


# --- the album --------------------------------------------------------------------------------------------


@pytest.fixture
def album(tmp_path):
    """Twelve seconds of a phone that sends eight pictures a second, with a hole in the middle."""
    a = Album(tmp_path / "ring" / "cam", config(tmp_path))
    now = time.time()
    for n in range(96):
        if not 40 <= n < 44:
            a.add(shot(60 + n), now - 12 + n / 8)
    a.now = now
    return a


def test_pictures_are_found_again_by_their_time(album):
    at, path = album.newest()
    assert at == pytest.approx(album.now - 12 + 95 / 8, abs=0.002)
    assert read(path).mean() > 100
    got = list(album.stills(album.now - 10, album.now - 8, 2, 320, 180))
    assert [p.shape for _, p in got] == [(180, 320, 3)] * 5
    assert all(abs(t - (album.now - 10 + i / 2)) <= 0.13 for i, (t, _) in enumerate(got)), "each picture says when it was taken"
    assert list(album.stills(album.now + 60, album.now + 61, 2, 320, 180)) == []


def test_a_clip_is_as_long_as_the_moment_was(album, tmp_path):
    out = tmp_path / "clip.mp4"
    assert album.clip(album.now - 9, album.now - 3, out), "also over the hole"
    seen = about(str(out), album.s)
    assert (seen.width, seen.height, seen.codec, seen.fps) == (640, 360, "h264", 10.0)
    video = cv2.VideoCapture(str(out))
    assert video.get(cv2.CAP_PROP_FRAME_COUNT) / 10 == pytest.approx(6, abs=0.3)
    assert not album.clip(album.now + 60, album.now + 66, out), "nothing is made up for a moment nobody filmed"


def test_old_pictures_go(album):
    assert album.clean(6) == pytest.approx(44, abs=2)
    left = album.every()
    size = left[0][1].stat().st_size
    make_room([album], 10.5 * size)
    assert len(album.every()) == pytest.approx(10, abs=1), "the oldest go first when the room is full"
    assert album.newest()[1].exists()


def test_the_newest_picture_only_once_and_never_an_old_one(tmp_path):
    a = Album(tmp_path / "cam", config(tmp_path))
    reader = Arriving(a, a.s, 320, 180)
    reader.start()
    try:
        a.add(shot(), time.time() - 30)
        time.sleep(0.2)
        assert reader.take() is None, "from half a minute ago"
        at = time.time()
        a.add(shot(120), at)
        time.sleep(0.2)
        got = reader.take()
        assert got[0] == pytest.approx(at, abs=0.001) and got[1].shape == (180, 320, 3)
        assert reader.take() is None
        a.add(shot(120, (360, 640)), time.time())
        time.sleep(0.2)
        assert reader.turned and reader.take() is None
    finally:
        reader.stop()


def test_a_recording_plays_as_if_it_happened_now(tmp_path):
    film = tmp_path / "from the phone's gallery.mov"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:r=25:d=1.5", "-c:v", "mpeg4", film], check=True)
    a = Album(tmp_path / "cam", config(tmp_path))
    player = Player(film, a, a.s)
    began = time.time()
    player.start()
    try:
        while len(a.every()) < 16 and time.time() < began + 15:
            time.sleep(0.05)
    finally:
        player.stop()
    times = [t for t, _ in a.every()]
    assert len(times) >= 16, "it begins again when it is over"
    assert times[-1] - times[0] > 1.5, "at the speed of life"
    assert read(a.newest()[1]).shape == (360, 640, 3)


# --- without ffprobe, as on a laptop with only the packaged ffmpeg --------------------------------------------


def test_what_ffmpeg_says_about_a_film_is_understood(tmp_path):
    film = tmp_path / "a.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=704x576:r=12:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", film], check=True)
    said = subprocess.run(["ffmpeg", "-hide_banner", "-i", film], capture_output=True, text=True, check=False).stderr
    assert understood(said) == Stream(704, 576, 12.0, "h264") == about(str(film), config(tmp_path))
    line = "  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv, bt709), 1920x1080, 4531 kb/s, 29.97 fps, 30 tbr, 600 tbn (default)"
    assert understood(line) == Stream(1920, 1080, 29.97, "hevc")
    assert understood("  Stream #0:0: Video: mjpeg (Baseline), yuvj422p(pc, bt470bg/unknown/unknown), 640x480 [SAR 1:1 DAR 4:3], 25 tbr, 25 tbn") == Stream(640, 480, 25.0, "mjpeg")
    assert understood("rtsp://10.0.0.1/x: Connection refused") is None


def test_the_packaged_video_program_is_enough(tmp_path, monkeypatch):
    packaged = pytest.importorskip("imageio_ffmpeg").get_ffmpeg_exe()
    monkeypatch.setattr("wi.vision.stream.shutil.which", lambda name: None)
    _tool.cache_clear()
    try:
        s = config(tmp_path)
        assert tool("ffmpeg", s) == packaged and tool("ffprobe", s) == ""
        film = tmp_path / "a.mp4"
        subprocess.run([packaged, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:r=10:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", film], check=True)
        assert about(str(film), s) == Stream(640, 360, 10.0, "h264")
        assert about(str(tmp_path / "none.mp4"), s) is None
    finally:
        _tool.cache_clear()


# --- over the web --------------------------------------------------------------------------------------------------


def send(phone, camera, key, picture=None, expect=200, age=None):
    head = {"X-Key": key, "Content-Type": "image/jpeg", **({"X-Age": str(age)} if age is not None else {})}
    return phone._answer(phone.raw("POST", f"/api/eye/{camera}", headers=head, content=shot() if picture is None else picture), expect)


def test_only_the_phone_with_the_key_is_the_camera(owner, boss, server, world):
    from web import Phone

    boss.post("/api/camera/device", {"name": "Door"}, 403)
    made = owner.post("/api/camera/device", {"name": "Door"})
    camera, key = made["camera"]["id"], made["key"]
    assert made["camera"]["kind"] == "device" and made["camera"]["gate_line"]["a"] == [0.5, 0], "a line across the middle to begin with"
    assert key not in str(world.admin.all("select * from wi.camera")) + str(owner.get("/api/events")) + str(owner.get(f"/api/camera/{camera}"))
    stranger = Phone(server, None)  # nobody is signed in on the phone at the door
    assert send(stranger, camera, "wrong", expect=401)["message"] == "Another phone is this camera now."
    send(stranger, str(uuid.uuid4()), key, expect=404)
    assert stranger._answer(stranger.raw("GET", f"/api/eye/{camera}", headers={"X-Key": key}), 200)["site"] == "Test godown"
    stranger.get("/api/stock", 401)
    before = time.time()
    said = send(stranger, camera, key, age=400)
    assert said["at"] == pytest.approx(before - 0.4, abs=0.3) and said["seen"] is None
    at, path = newest_in(server.s.quick("ring") / camera)
    assert at == pytest.approx(said["at"], abs=0.002) and path.read_bytes() == shot(), "kept exactly as it came"
    assert send(stranger, camera, key, b"GIF89a....", 422)["message"] == "This picture cannot be read."
    send(stranger, camera, key, shot(size=(80, 60)), 422)
    send(stranger, camera, key, b"\xff" * 3_000_001, 413)

    new = owner.post(f"/api/camera/{camera}/key")
    assert new["url"] is None, "without a safe address no phone lets a page use its camera, so none is offered"
    send(stranger, camera, key, expect=401)
    send(stranger, camera, new["key"])
    owner.put(f"/api/camera/{camera}", {"name": "Door", "is_gate": True, "enabled": False})
    server.app.state.box.eyes.clear()
    assert send(stranger, camera, new["key"], expect=409)["message"] == "This camera is switched off."


def test_the_invitation_for_a_phone(world, tmp_path, monkeypatch):
    from web import Phone
    from zxingcpp import read_barcodes

    monkeypatch.setattr("wi.vision.discover.own_addresses", lambda: ["192.168.1.5"])
    with web(world, tmp_path, safe_port=8443, cert=tmp_path / "lock.pem") as client:
        owner = Phone(client, world.owner)
        camera = owner.post("/api/camera/device", {"name": "Phone"})["camera"]["id"]
        got = owner.post(f"/api/camera/{camera}/key")
        assert got["url"] == f"https://192.168.1.5:8443/cam#{camera}.{got['key']}"
        rows = np.array([[255 * (c == "0") for c in row] for row in got["qr"]], np.uint8)
        big = np.kron(np.pad(rows, 4, constant_values=255), np.ones((6, 6), np.uint8))
        assert [r.text for r in read_barcodes(big)] == [got["url"]], "a phone reads it"
        seen = str(world.admin.all("select * from wi.event")) + str(owner.get("/api/events"))
        assert got["key"] not in seen


def test_a_recording_becomes_a_camera(owner, boss, server, tmp_path):
    film = tmp_path / "clip.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:r=10:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", film], check=True)

    def put(who, data, name, expect):
        return who._answer(who.raw("POST", "/api/camera/film", files={"file": ("../../x.MP4", io.BytesIO(data))}, data={"name": name}), expect)

    put(boss, film.read_bytes(), "Clip", 403)
    assert put(owner, b"no film at all" * 100, "Clip", 422)["message"] == "This film cannot be opened."
    row = put(owner, film.read_bytes(), "Clip", 200)["camera"]
    assert row["kind"] == "file" and (server.s.data / row["main_url"]).read_bytes() == film.read_bytes()
    assert put(owner, film.read_bytes(), "Clip", 409)["message"] == "This name is already used."
    assert len(list((server.s.data / "films").iterdir())) == 1, "a film that was not taken is not left behind"


def test_smooth_pictures_and_what_was_seen_travel_apart(owner, server):
    camera = owner.post("/api/camera/device", {"name": "Door"})
    key = camera["camera"]["id"]
    album, folder, stop = Album(server.s.quick("ring") / key, server.s), server.s.quick("live"), threading.Event()

    def phone():
        n = 0
        while not stop.is_set():
            n += 1
            at = time.time()
            album.add(shot(60 + n % 100), at)
            if n % 3 == 0:  # the computer looks at every third one
                live.write(folder / f"{key}.now", live.pack({"at": at, "people": [], "cartons": [[0.9, 0.1, 0.1, 0.2, 0.2]], "size": [64, 36]}, b"small picture"))
            time.sleep(0.08)

    sender = threading.Thread(target=phone)
    sender.start()
    try:
        threading.Timer(1.6, lambda: setattr(server.app.state.box.hub, "closed", True)).start()
        answer = owner.raw("GET", f"/api/live/pictures?cameras={key}&rate=12&smooth=true")
    finally:
        stop.set()
        sender.join()
    raw, scenes = [], []
    for _, body in parts(io.BytesIO(answer.content)):
        view, picture = live.unpack(body)
        (raw if view.get("raw") else scenes).append((view["at"], view, picture))
    assert 10 <= len(raw) <= 20 and all(p[:2] == b"\xff\xd8" for *_, p in raw)
    assert 3 <= len(scenes) <= 8 and all(p == b"" and v["cartons"] for _, v, p in scenes)
    taken = [a for a, *_ in raw]
    assert all(min(abs(a - t) for t in taken) < 0.12 for a, *_ in scenes), "both carry the time of the camera, so they can be put together"
