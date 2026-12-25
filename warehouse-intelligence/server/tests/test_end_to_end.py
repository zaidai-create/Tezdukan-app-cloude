"""Everything at once, with the shipped models: films play in a pretend recorder, the camera program watches
them through its real network connection, and what it saw arrives on the owner's phone with proof."""

from __future__ import annotations

import json
import time

import pytest
from web import Phone, web

from wi.config import Settings
from wi.demo.pool import FILMS
from wi.demo.stage import Stage, ready
from wi.demo.world import CAMERAS, DOOR
from wi.jobs.worker import Worker
from wi.learning.models import register_factory

pytestmark = pytest.mark.slow
MODELS = Settings(_env_file=None).models
TABLE = next(f["name"] for f in json.loads((FILMS / "films.json").read_text()) if f["camera"] == "Opening table" and f["real"])


@pytest.fixture
def running(world, tmp_path):
    if not (MODELS / "embed" / "model.onnx").exists() or not (MODELS / "detector" / "model.onnx").exists():
        pytest.skip("the models are not here (wi fetch)")
    # One carries a carton out through the gate, one carries inside the hall, one walks with empty hands.
    wide = {"receiving": [[0, 0], [1, 0], [1, 1], [0, 1]]}
    a, b, inside = (list(CAMERAS["Gate"].put(*p)) for p in DOOR)
    films = [ready(FILMS / f"{film}.mp4", tmp_path / "films" / name) for name, film in (("Gate", "out-1"), ("Table", TABLE), ("Quiet", "empty-1"))]
    films = [f.__class__(f.name, f.main, f.sub, {"zones": wide, **({"gate_line": {"a": a, "b": b, "inside": inside}} if f.name == "Gate" else {})}) for f in films]
    for name, gate in (("Gate", True), ("Table", False), ("Quiet", False)):
        world.app.insert("camera", {"name": name, "main_url": "rtsp://127.0.0.1/none", "sub_url": "rtsp://127.0.0.1/none", "is_gate": gate})
    s = Settings(_env_file=None, admin_db=world.urls["postgres"], app_db=world.urls["wi_app"], worker_db=world.urls["wi_worker"], data=tmp_path / "data", threads=1, detectors=2, watch_fps=5, scan_minutes=0.1)
    register_factory(world.admin, s)
    stage, worker = Stage(world.worker, s, films), Worker(world.worker, s)
    stage.start()
    worker.start()
    try:
        yield stage
    finally:
        stage.stop()
        worker.stop()


def until(seconds, check):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if found := check():
            return found
        time.sleep(0.3)
    return check()


def test_from_the_camera_to_the_phone(world, running, tmp_path):
    app = world.app
    before = app.value("select count(*) from wi.ledger_tx")
    ok = until(40, lambda: app.value("select count(*) = 3 from wi.camera_state where status = 'ok'"))
    assert ok, app.all("select c.name, s.status, s.detail from wi.camera_state s join wi.camera c on c.id = s.camera_id")

    seen = lambda name: app.all("""select m.*, v.clip_id, v.snapshot_id, v.strip_id from wi.movement m join wi.movement_view v on v.movement_id = m.id join wi.camera c on c.id = v.camera_id where c.name = %s order by m.started_at""", (name,))  # noqa: E731
    assert until(45, lambda: seen("Gate") and seen("Table")), "both people who carry are noticed"
    assert seen("Gate")[0]["direction"] == "out", "the way through the door is known"
    m = seen("Table")[0]
    assert until(25, lambda: app.value("select bool_and(state = 'ready') from wi.evidence where id = any(%s)", ([m["clip_id"], m["snapshot_id"], m["strip_id"]],))), app.all("select kind, state, detail from wi.evidence")
    assert seen("Quiet") == [], "a person without a carton is no movement"
    assert m["verdict"] == "pending", "a new warehouse asks first"

    with web(world, tmp_path, data=running.s.data) as client:
        phone = Phone(client, world.owner)
        page = phone.get(f"/api/movement/{m['id']}")
        [view] = [v for v in page["views"] if v["clip_id"] == str(m["clip_id"])]
        assert view["clip"] == "ready"
        clip = phone.raw("GET", f"/api/evidence/{m['clip_id']}")
        assert clip.headers["content-type"] == "video/mp4"
        assert len(clip.content) > 20_000
        assert phone.raw("GET", f"/api/evidence/{m['snapshot_id']}").content[:2] == b"\xff\xd8"
        phone.post("/api/questions/more")
        assert until(15, lambda: any(q["kind"] == "is_movement" for q in phone.get("/api/questions")["questions"])), "it asks whether that was right"
        q = next(x for x in phone.get("/api/questions")["questions"] if x["kind"] == "is_movement")
        phone.do("question_answer", question=q["id"], answer="yes")
        assert app.value("select value from wi.label_fact where subject_id = %s", (q["movement"]["id"],)) is True

    assert app.value("select count(*) from wi.ledger_tx") == before, "seeing never changes stock"
    assert app.value("select wi.event_chain_broken_at()") is None
