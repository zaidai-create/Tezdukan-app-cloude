"""Cameras through the web server: found, tied to the hall, watched live, and never leaking a password."""

from __future__ import annotations

import io
import json
import re
import struct
import subprocess
import threading
import time
import uuid

import cv2
import numpy as np
import pytest
from dotenv import dotenv_values
from web import Phone, web

from wi.config import Settings
from wi.demo.recorder import Channel, Film, Recorder
from wi.vision import now as live


@pytest.fixture(scope="module")
def nvr(tmp_path_factory):
    path = tmp_path_factory.mktemp("film") / "a.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:r=10:d=4", "-c:v", "libx264", "-g", "10", "-bf", "0", "-pix_fmt", "yuv420p", "-preset", "ultrafast", path], check=True)
    film = Film.load([path])
    r = Recorder([Channel("Gate", film, film), Channel("Hall", film, film)]).start()
    yield r
    r.stop()


@pytest.fixture
def env(tmp_path, monkeypatch):
    path = tmp_path / "wi.env"
    path.write_text("# made by the installer\nWI_PORT=8080\nWI_NVR_USER=old\n")
    monkeypatch.setenv("WI_ENV_FILE", str(path))
    return path


def camera(owner, name="Door", **more):
    return owner.post("/api/camera", {"name": name, "main_url": "rtsp://10.0.0.5/cam/realmonitor?channel=1&subtype=0", "sub_url": "rtsp://10.0.0.5/cam/realmonitor?channel=1&subtype=1", **more})


def test_taking_over_the_cameras_of_a_recorder(owner, boss, server, env, nvr):
    login = {"host": "127.0.0.1", "user": "viewer", "password": "view-only-1", "http_port": nvr.http_port, "rtsp_port": nvr.rtsp_port}
    boss.post("/api/recorder", login, 403)
    assert owner.post("/api/recorder", {**login, "password": "nope"}, 422)["message"] == "The recorder does not accept this user name or password."
    assert owner.post("/api/recorder", {**login, "http_port": 1}, 422)["message"] == "The recorder does not answer at this address."
    assert "nope" not in env.read_text()
    box = owner.post("/api/recorder", login)
    assert box["model"].startswith("DHI-NVR") and [x["name"] for x in box["channels"]] == ["Gate", "Hall"]
    # The login is remembered in the settings file and nowhere else.
    kept = dotenv_values(env)
    assert (kept["WI_NVR_USER"], kept["WI_NVR_PASSWORD"], kept["WI_PORT"]) == ("viewer", "view-only-1", "8080")
    assert env.stat().st_mode & 0o777 == 0o600
    assert server.s.nvr_password.get_secret_value() == "view-only-1"
    gate = box["channels"][0]
    size = owner.post("/api/cameras/try", {"url": gate["sub_url"]})
    assert (size["width"], size["height"]) == (640, 360)
    assert owner.post("/api/cameras/try", {"url": gate["sub_url"].replace("channel=1", "channel=9")}, 422)["message"] == "No picture came from this address."
    owner.post("/api/cameras", {"cameras": [{"name": x["name"], "channel": x["channel"], "main_url": x["main_url"], "sub_url": x["sub_url"], "is_gate": x["name"] == "Gate"} for x in box["channels"]]})
    rows = owner.get("/api/cameras")
    assert [(r["name"], r["kind"], r["is_gate"], r["status"]) for r in rows] == [("Gate", "dahua", True, "offline"), ("Hall", "dahua", False, "offline")]
    everything = json.dumps([rows, owner.get(f"/api/camera/{rows[0]['id']}"), owner.get("/api/events"), box])
    assert "view-only-1" not in everything
    assert [x["used_by"] for x in owner.post("/api/recorder", login)["channels"]] == ["Gate", "Hall"]


def test_a_password_inside_an_address_never_reaches_the_database(owner, boss, world, server, env):
    odd = "p@ss/w:rd'\\\"$x #1"
    from urllib.parse import quote

    row = owner.post("/api/camera", {"name": "Side", "main_url": f"rtsp://admin:{quote(odd, safe='')}@192.168.1.20:554/stream1"})
    assert (row["main_url"], row["sub_url"], row["kind"]) == ("rtsp://192.168.1.20:554/stream1",) * 2 + ("rtsp",)
    assert "ss/w" not in json.dumps(world.app.all("select * from wi.camera"), default=str) + json.dumps(owner.get("/api/events"))
    # What the camera program reads after its restart is exactly what was typed.
    again = Settings(_env_file=env)
    assert again.logins["192.168.1.20"][0] == "admin" and again.logins["192.168.1.20"][1].get_secret_value() == odd
    assert again.with_login("rtsp://192.168.1.20:554/stream1") == f"rtsp://admin:{quote(odd, safe='')}@192.168.1.20:554/stream1"
    assert again.with_login("rtsp://192.168.1.9/x").startswith("rtsp://old:@192.168.1.9")
    assert "main_url" not in boss.get(f"/api/camera/{row['id']}"), "addresses only for who sets cameras up"
    owner.post("/api/camera", {"name": "File", "main_url": "file:///etc/passwd"}, 422)
    owner.post("/api/camera", {"name": "Copy", "main_url": "ftp://10.0.0.1/x"}, 422)
    # Camera programs for phones speak http. Their password is hidden the same way, and the recorder's login is not for them.
    phone = owner.post("/api/camera", {"name": "Phone", "main_url": "http://me:s3cret-x@192.168.1.31:8080/video"})
    assert (phone["main_url"], phone["kind"]) == ("http://192.168.1.31:8080/video", "rtsp")
    again = Settings(_env_file=env)
    assert again.with_login("http://192.168.1.31:8080/video") == "http://me:s3cret-x@192.168.1.31:8080/video"
    assert again.with_login("http://192.168.1.77/video") == "http://192.168.1.77/video"


def test_changing_a_camera_is_written_down(owner, env):
    row = camera(owner, is_gate=True)
    same = owner.put(f"/api/camera/{row['id']}", {"name": "Main door", "is_gate": True, "read_tags": True, "main_url": row["main_url"], "enabled": False})
    assert (same["name"], same["read_tags"], same["enabled"], same["sub_url"]) == ("Main door", True, False, row["sub_url"])
    [text, _] = [e["text"] for e in owner.get(f"/api/events?thing=camera:{row['id']}")]
    assert text == "Owner changed the camera “Main door”: name: Door → Main door; watching: Yes → No; reads labels on the shelf: No → Yes"
    owner.put(f"/api/camera/{row['id']}", {"name": "Main door", "main_url": "ftp://x"}, 422)
    owner.get(f"/api/camera/{uuid.uuid4()}", 404)


def test_drawing_places_the_door_and_the_plan(owner, boss, world, env):
    row = camera(owner)
    path = f"/api/camera/{row['id']}/drawing"
    box = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]
    given = {"zones": [{"zone": world.zones["gate"], "shape": box}], "gate_line": {"a": [0.5, 0], "b": [0.5, 1], "inside": [0.9, 0.5]},
             "floor_points": [[0.1, 0.9, 0, 0], [0.9, 0.9, 6, 0], [0.7, 0.3, 6, 8], [0.3, 0.3, 0, 8]]}
    boss.put(path, given, 403)
    out = owner.put(path, given)
    assert out["zones"][0]["name"] == "gate" and out["gate_line"]["inside"] == [0.9, 0.5] and out["fits_within_m"] == 0
    assert next(c for c in owner.get("/api/cameras") if c["id"] == out["id"])["gate_line"] == out["gate_line"], "the live picture draws the line"
    assert out["on_plan"] is True
    [cam] = owner.get("/api/map")["cameras"]
    area = np.array(cam["area"])
    assert len(area) == 12 and area[:, 1].max() > 7, "the floor this camera sees"
    assert "places in the picture: set anew" in owner.get(f"/api/events?thing=camera:{row['id']}")[0]["text"]
    before = len(owner.get(f"/api/events?thing=camera:{row['id']}"))
    owner.put(path, given)
    assert len(owner.get(f"/api/events?thing=camera:{row['id']}")) == before
    assert owner.put(path, {**given, "floor_points": given["floor_points"][:3]}, 422)["message"].startswith("At least four points")
    assert owner.put(path, {**given, "floor_points": [[0.1, 0.1, 0, 0], [0.2, 0.2, 1, 1], [0.3, 0.3, 2, 2], [0.4, 0.4, 3, 3]]}, 422)["message"].startswith("These points lie on one line")
    assert owner.put(path, {**given, "gate_line": {"a": [0.5, 0.5], "b": [0.5, 0.5], "inside": [0.9, 0.5]}}, 422)["message"].startswith("Draw the line")
    owner.put(path, {"zones": [{"zone": str(uuid.uuid4()), "shape": box}]}, 404)
    owner.put(path, {"zones": [{"zone": world.zones["gate"], "shape": [[0, 0], [2, 0], [1, 1]]}]}, 422)
    assert owner.post(f"/api/camera/{row['id']}/view")["view_set_at"]


def test_a_stopped_camera_program_is_not_shown_as_watching(owner, world, env):
    """`ok` in the table only counts while somebody renews it."""
    row = camera(owner)
    for age, status in (("10 seconds", "ok"), ("5 minutes", "offline")):
        world.worker.run("insert into wi.camera_health (camera_id, status, since, checked_at) values (%s, 'ok', now() - interval '1 hour', now() - %s::interval) on conflict (camera_id) do update set checked_at = excluded.checked_at", (row["id"], age))
        assert owner.get("/api/now")["cameras"][0]["status"] == status
        assert owner.get("/api/cameras")[0]["status"] == status
    assert owner.get("/api/system")["programs"]["cameras"]["ok"] is False


def show(folder, key, at, value=100):
    """What the camera program leaves in memory for the screens."""
    picture = np.full((36, 64, 3), value, np.uint8)
    path = folder / f"{key}.now"
    path.with_suffix(".part").write_bytes(live.pack({"at": at, "people": [], "cartons": [], "size": [64, 36]}, cv2.imencode(".jpg", picture)[1].tobytes()))
    path.with_suffix(".part").replace(path)


def parts(data: io.BytesIO):
    while head := data.read(4):
        n = struct.unpack(">I", head)[0]
        body = data.read(n)
        yield str(uuid.UUID(bytes=body[:16])), body[16:]


def test_live_pictures_of_all_cameras_over_one_line(owner, hand, world, server, env):
    a, b = camera(owner, "A")["id"], camera(owner, "B", sub_url="rtsp://10.0.0.5/cam/realmonitor?channel=2&subtype=1")["id"]
    folder = server.s.quick("live")
    assert owner.get(f"/api/camera/{a}/picture", 503)["message"] == "The camera sends no picture right now."
    show(folder, a, time.time())
    r = owner.raw("GET", f"/api/camera/{a}/picture")
    assert r.headers["content-type"] == "image/jpeg" and cv2.imdecode(np.frombuffer(r.content, np.uint8), 1).shape == (36, 64, 3)
    assert live.wanted(folder, a), "somebody looks, so this camera sends every picture"
    hand.get(f"/api/live/pictures?cameras={a}", 403)

    stop = threading.Event()

    def film():
        n = 0
        while not stop.is_set():
            n += 1
            show(folder, a, time.time(), 60 + n % 100)
            time.sleep(0.05)

    maker = threading.Thread(target=film)
    maker.start()
    try:
        got = {a: [], b: []}
        threading.Timer(1.6, lambda: setattr(server.app.state.box.hub, "closed", True)).start()  # ends the endless answer
        answer = owner.raw("GET", f"/api/live/pictures?cameras={a},{b}&rate=5")
        for key, body in parts(io.BytesIO(answer.content)):
            got[key].append(body)
    finally:
        stop.set()
        maker.join()
    times = [live.unpack(x)[0]["at"] for x in got[a]]
    assert 4 <= len(times) <= 10 and times == sorted(set(times)), "five a second, each only once"
    assert got[b] == [b""], "a camera without a picture says so"


def test_a_signed_out_person_loses_the_live_picture(world, server, owner):
    import asyncio

    from wi.api.cameras import still_in

    call = server.app.state.box.glance(world.supervisor, "en")
    assert asyncio.run(still_in(call))
    world.app.call("sign_out", world.supervisor)
    assert not asyncio.run(still_in(call))
    call = server.app.state.box.glance(world.owner, "en")
    assert asyncio.run(still_in(call))


def test_changes_reach_open_screens(world, tmp_path, env):
    with web(world, tmp_path) as client:
        hub = client.app.state.box.hub
        said: list[str] = []

        def listen():
            said.append(Phone(client, world.owner).raw("GET", "/api/live").text)

        reader = threading.Thread(target=listen)
        reader.start()
        end = time.time() + 10
        while not hub.screens and time.time() < end:
            time.sleep(0.05)
        world.app.call("shift_set", world.owner, world.people["hand"], True)
        (client.s.quick("live") / "floor.json").write_text('{"at": 1, "people": [], "places": []}')
        time.sleep(1.2)
        hub.close()
        reader.join(10)
        assert said and "event: hello" in said[0]
        kinds = {k for line in re.findall(r"event: change\ndata: (.*)", said[0]) for k in json.loads(line)}
        assert any("shift" in k for k in kinds), said[0]
        assert 'event: floor\ndata: {"at": 1' in said[0]


def test_finding_recorders_looks_only_around_here(owner, boss, monkeypatch):
    from wi.vision import discover

    monkeypatch.setattr(discover, "scan", lambda: [discover.Found("192.168.1.108", True, True, False)])
    boss.post("/api/cameras/find", expect=403)
    assert owner.post("/api/cameras/find") == [{"host": "192.168.1.108", "dahua": True, "rtsp": True, "onvif": False, "known": False}]
