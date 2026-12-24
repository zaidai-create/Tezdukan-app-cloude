"""Camera access against a pretend Dahua recorder: the same addresses, login and video as a real one."""

from __future__ import annotations

import datetime as dt
import ipaddress
import subprocess
import time

import cv2
import httpx
import numpy as np
import pytest

from wi.config import Settings, hide_login
from wi.demo.recorder import Channel, Film, Recorder
from wi.vision.dahua import Dahua, place_in, playback_url
from wi.vision.discover import scan
from wi.vision.health import HealthCheck
from wi.vision.stream import Live, Ring, make_room, pictures, size_of


@pytest.fixture(scope="module")
def films(tmp_path_factory):
    """A white square that moves right by 40 pixels a second, so the time can be read from the picture."""
    folder = tmp_path_factory.mktemp("films")
    out = {}
    for name, w, h in (("main", 1280, 720), ("sub", 640, 360)):
        k = w / 640
        box = f"color=c=0x303030:s={w}x{h}:r=15:d=12[a];color=c=white:s={int(40 * k)}x{int(40 * k)}:r=15:d=12[b];[a][b]overlay=x='{40 * k}*t':y={int(160 * k)}"
        path = folder / f"{name}.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-filter_complex", box, "-c:v", "libx264", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p", "-preset", "ultrafast", path], check=True)
        out[name] = Film.load([path])
    return out


@pytest.fixture
def nvr(films):
    r = Recorder([Channel("Gate", films["main"], films["sub"]), Channel("Hall", films["main"], films["sub"], online=False)]).start()
    yield r
    r.stop()


def config(tmp_path, **more):
    return Settings(data=tmp_path, nvr_user="viewer", nvr_password="view-only-1", _env_file=None, **more)


def square(picture) -> float:
    """Where the white square is, in seconds of film."""
    columns = np.nonzero((picture[:, :, 0] > 180).sum(0) > 10)[0]
    return float(columns.min()) / picture.shape[1] * 640 / 40


def live(nvr, channel=1, sub=1):
    return f"rtsp://127.0.0.1:{nvr.rtsp_port}/cam/realmonitor?channel={channel}&subtype={sub}"


def test_the_film_is_read_whole(films):
    assert len(films["sub"].pictures) == 180
    assert films["sub"].keys[:3] == [0, 30, 60]


def test_live_pictures_arrive_and_show_the_right_moment(nvr, tmp_path):
    got = []
    for picture in pictures(live(nvr), config(tmp_path), 5, 640, 360):
        got.append(square(picture))
        if len(got) == 12:
            break
    steps = np.diff(got)
    assert np.allclose(steps[2:], 0.2, atol=0.08), got


def test_a_wrong_password_gives_no_picture_and_is_not_written_to_the_log(nvr, tmp_path, caplog):
    s = Settings(data=tmp_path, nvr_user="viewer", nvr_password="wr0ng", _env_file=None)
    assert list(pictures(live(nvr), s, 5, 640, 360)) == []
    assert "401" in caplog.text
    assert "wr0ng" not in caplog.text


def test_a_channel_that_is_off_gives_nothing(nvr, tmp_path):
    assert list(pictures(live(nvr, 2), config(tmp_path), 5, 640, 360)) == []
    assert size_of(live(nvr, 2), config(tmp_path)) is None


def test_the_size_of_a_stream(nvr, tmp_path):
    assert size_of(live(nvr, 1, 0), config(tmp_path)) == (1280, 720, 15.0)


def test_the_reader_keeps_only_the_newest_picture_and_reconnects(nvr, tmp_path):
    reader = Live(live(nvr), config(tmp_path), 5, 640, 360)
    reader.start()
    try:
        deadline = time.time() + 15
        while reader.take() is None and time.time() < deadline:
            time.sleep(0.05)
        time.sleep(1.2)
        at, picture = reader.take()
        assert time.time() - at < 0.6
        assert picture.shape == (360, 640, 3)
        assert reader.take() is None, "a picture is handed out once"
        nvr.channels[0].online = False
        time.sleep(1.5)
        reader.take()
        assert reader.take() is None
        nvr.channels[0].online = True
        deadline = time.time() + 15
        while (again := reader.take()) is None and time.time() < deadline:
            time.sleep(0.1)
        assert again, "the reader comes back by itself"
    finally:
        reader.stop()


def test_the_ring_gives_clips_and_sharp_pictures_for_a_moment(nvr, tmp_path):
    s = config(tmp_path)
    ring = Ring(tmp_path / "ring", live(nvr, 1, 0), s)
    ring.start()
    time.sleep(9)
    now = time.time()
    try:
        start, end = now - 5, now - 2
        assert ring.clip(start, end, tmp_path / "clip.mp4")
        assert size_of(str(tmp_path / "clip.mp4"), s)[:2] == (1280, 720)
        stills = list(ring.stills(start, end, 2, 1280, 720))
        assert len(stills) in (5, 6, 7)
        # The square shows which moment each picture really is from.
        for at, picture in stills[1:]:
            film_time = (at - nvr.started) % 12
            assert abs(square(picture) - film_time) < 0.7, (square(picture), film_time)
        assert ring.clip(now - 9000, now - 8990, tmp_path / "none.mp4") is False
        assert make_room([ring], 1e12) == 0
        assert make_room([ring], 0) >= 1, "the oldest files make room"
        ring.clean(0)
        assert not ring.files(start, end)
    finally:
        ring.stop()


def test_the_recorders_web_commands(nvr):
    d = Dahua("127.0.0.1", "viewer", "view-only-1", nvr.http_port, nvr.rtsp_port)
    assert d.about()["deviceType"].startswith("DHI-NVR")
    assert [(c.number, c.name) for c in d.channels()] == [(1, "Gate"), (2, "Hall")]
    assert abs((d.clock() - dt.datetime.now()).total_seconds()) < 3
    picture = cv2.imdecode(np.frombuffer(d.snapshot(1), np.uint8), cv2.IMREAD_COLOR)
    assert picture.shape == (720, 1280, 3)
    with pytest.raises(httpx.HTTPStatusError):
        Dahua("127.0.0.1", "viewer", "nope", nvr.http_port).about()


def test_old_video_from_the_recorder_both_ways(nvr, tmp_path):
    d = Dahua("127.0.0.1", "viewer", "view-only-1", nvr.http_port, nvr.rtsp_port)
    nvr.started = time.time() - 100
    start = dt.datetime.fromtimestamp(nvr.started + 36)
    end = start + dt.timedelta(seconds=3)
    assert d.download(1, start, end, tmp_path / "x.dav") > 5000
    frames = list(pictures(str(tmp_path / "x.dav"), config(tmp_path), 5, 640, 360, live=False))
    assert frames
    url = playback_url("127.0.0.1", nvr.rtsp_port, 1, start, end)
    frames = list(pictures(url, config(tmp_path), 5, 640, 360))
    assert len(frames) >= 14
    nvr.loadfile_works = False
    assert d.download(1, start, end, tmp_path / "y.dav") == 0, "some firmware answers with nothing"


def test_finding_a_recorder_on_the_network(nvr):
    here = [ipaddress.ip_network("127.0.0.1/32")]
    [found] = scan(here, 0.3, {nvr.rtsp_port: "rtsp", nvr.http_port: "http"})
    assert found.host == "127.0.0.1"
    assert found.rtsp
    assert scan([ipaddress.ip_network("8.8.8.0/30")]) == [], "never looks outside the own network"


def test_addresses_and_passwords():
    assert place_in("rtsp://a:b@10.0.0.5:5544/cam/realmonitor?channel=3&subtype=0") == ("10.0.0.5", 5544, 3)
    assert place_in("rtsp://10.0.0.9/stream1") is None
    s = Settings(nvr_user="viewer", nvr_password="p@ss/w:rd", _env_file=None)
    url = s.with_login("rtsp://10.0.0.5:554/cam/realmonitor?channel=1&subtype=1")
    assert url == "rtsp://viewer:p%40ss%2Fw%3Ard@10.0.0.5:554/cam/realmonitor?channel=1&subtype=1"
    assert hide_login(f"error in {url}") == "error in rtsp://***@10.0.0.5:554/cam/realmonitor?channel=1&subtype=1"


# --- camera health -------------------------------------------------------------------------------


def scene(seed=0, shift=0, light=1.0, noise=3):
    rng = np.random.default_rng(1)
    big = np.full((360, 900, 3), 90, np.uint8)
    for _ in range(60):
        x, y, w, h = rng.integers(0, 860), rng.integers(0, 330), rng.integers(20, 90), rng.integers(15, 60)
        big[y : y + h, x : x + w] = rng.integers(40, 220, 3)
    view = big[:, 100 + shift : 740 + shift].astype(np.float32) * light
    return np.clip(view + np.random.default_rng(seed).normal(0, noise, view.shape), 0, 255).astype(np.uint8)


def status(pictures_, reference=None, fps=5.0):
    check = HealthCheck(reference)
    return [check(p, fps).status for p in pictures_][-1]


def test_a_working_camera_is_ok():
    from wi.vision.health import small

    ref = small(scene())
    assert status([scene(i) for i in range(6)], ref) == "ok"
    assert status([scene(i, light=0.55) for i in range(6)], ref) == "ok", "dimmer light is not a fault"
    walked = [scene(i) for i in range(6)]
    for p in walked:
        p[100:330, 200:300] = 30  # somebody stands in front of the camera
    assert status(walked, ref) == "ok"


@pytest.mark.parametrize(("name", "make"), [
    ("offline", lambda i: None),
    ("frozen", lambda i: scene(1)),
    ("dark", lambda i: np.random.default_rng(i).integers(0, 6, (360, 640, 3), np.uint8)),
    ("covered", lambda i: np.clip(np.random.default_rng(i).normal(120, 2, (360, 640, 3)), 0, 255).astype(np.uint8)),
    ("moved", lambda i: scene(i, shift=70)),
])
def test_a_camera_that_does_not_watch_is_reported(name, make):
    from wi.vision.health import small

    assert status([make(i) for i in range(6)], small(scene())) == name
