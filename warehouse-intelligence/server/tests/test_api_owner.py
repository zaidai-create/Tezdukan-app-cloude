"""The owner's screens: what needs a yes or no, the proof next to it, people, reports, learning and settings."""

from __future__ import annotations

import datetime as dt
import uuid

import cv2
import numpy as np
import pytest
from web import Phone, web

from wi.vision.carry import WIDTH

SECOND = dt.timedelta(seconds=1)


def now():
    return dt.datetime.now(dt.UTC)


@pytest.fixture
def hall(world, server):
    """Two cameras and a way to let something happen in front of them, with its picture and clip."""
    w = world
    w.cameras = [str(w.app.insert("camera", {"name": n, "main_url": "x", "sub_url": n, "is_gate": n == "Door"})["id"]) for n in ("Door", "Hall")]
    with w.app.tx() as tx:
        tx.run("insert into wi.camera_zone (camera_id, zone_id, shape) values (%s, %s, '[[0,0],[1,0],[1,1]]')", (w.cameras[0], w.zones["gate"]))
    data = server.s.data
    rng = np.random.default_rng(1)

    def proof(tx, kind, name, body, at, camera):
        (data / "clips").mkdir(parents=True, exist_ok=True)
        (data / name).write_bytes(body)
        return tx.insert("evidence", {"kind": kind, "state": "ready", "camera_id": camera, "from_at": at, "to_at": at + 5 * SECOND, "path": name, "mime": "video/mp4" if kind == "clip" else "image/jpeg", "bytes": len(body), "source": "live"}, "id")["id"]

    def happen(direction="out", at=None, base=None, question="important", **more):
        at = at or now() - 60 * SECOND
        x = (base if base is not None else rng.normal(size=WIDTH)) + rng.normal(size=WIDTH) * 0.01
        with w.worker.tx() as tx:
            m = tx.insert("movement", {"started_at": at, "ended_at": at + 5 * SECOND, "direction": direction, "score": 0.7, "from_zone_id": w.zones["rack a"], "to_zone_id": w.zones["gate"], **more}, "id")["id"]
            jpg = cv2.imencode(".jpg", np.full((40, 60, 3), 90, np.uint8))[1].tobytes()
            clip = proof(tx, "clip", f"clips/{m}.mp4", bytes(range(256)) * 40, at, w.cameras[0])
            snap = proof(tx, "snapshot", f"clips/{m}.jpg", jpg, at, w.cameras[0])
            tx.insert("movement_view", {"movement_id": m, "camera_id": w.cameras[0], "started_at": at, "ended_at": at + 5 * SECOND, "score": 0.7, "track": [[0, 0.1, 0.1, 0.3, 0.9, 0.7]], "features": x.astype(np.float16).tobytes(), "clip_id": clip, "snapshot_id": snap}, "movement_id")
            if question:
                tx.insert("question", {"kind": "is_movement", "subject_id": m, "reason": question, "priority": 5, "model_score": 0.7}, "id")
        return str(m)

    w.happen = happen
    return w


# --- yes or no ------------------------------------------------------------------------------------------------


def test_answering_with_yes_and_no(owner, hand, hall):
    base = np.random.default_rng(3).normal(size=WIDTH)
    a, b = hall.happen(base=base), hall.happen(base=base, question=None)
    hall.happen(question=None)
    page = owner.get("/api/questions")
    assert page["waiting"] == 1
    [q] = page["questions"]
    assert q["text"] == "Is somebody really carrying goods here?"
    m = q["movement"]
    assert (m["id"], m["verdict"], m["views"][0]["clip"], m["views"][0]["track"]) == (a, "pending", "ready", [[0, 0.1, 0.1, 0.3, 0.9, 0.7]])
    hand.get("/api/questions", 403)
    hand.do("question_answer", 403, question=q["id"], answer="yes")
    owner.do("question_answer", 422, question=q["id"], answer="maybe")
    owner.do("question_answer", question=q["id"], answer="yes")
    page = owner.get("/api/questions")
    assert (page["waiting"], page["questions"], page["answered"]) == (0, [], {"month": 1, "total": 1})
    # What looks the same is offered, but nothing is copied to it.
    alike = owner.get(f"/api/movement/{a}/alike")
    assert [x["id"] for x in alike] == [b] and alike[0]["verdict"] == "pending" and alike[0]["alike"] > 0.97
    owner.do("movement_review", movement=b, answer="no")
    assert owner.get(f"/api/movement/{b}")["verdict"] == "no"
    one = owner.get(f"/api/movement/{a}")
    assert one["question"]["answer"] == "yes" and one["events"] and "near" in one
    assert [x["id"] for x in owner.get("/api/movements?state=no")] == [b]
    assert b not in [x["id"] for x in owner.get("/api/movements")]


def test_a_picture_with_boxes_to_check(owner, hall, server):
    (server.s.data / "frames").mkdir(parents=True)
    (server.s.data / "frames" / "f.jpg").write_bytes(cv2.imencode(".jpg", np.zeros((90, 160, 3), np.uint8))[1].tobytes())
    f = hall.worker.insert("frame", {"camera_id": hall.cameras[1], "at": now(), "path": "frames/f.jpg", "width": 160, "height": 90, "boxes": [["carton", 0.6, 0.1, 0.1, 0.4, 0.5]], "region": [0, 0, 0.5, 0.6]}, "id")["id"]
    hall.worker.insert("question", {"kind": "boxes_right", "subject_id": f, "reason": "unsure"}, "id")
    [q] = owner.get("/api/questions")["questions"]
    assert (q["kind"], q["frame"]["camera"], q["frame"]["region"]) == ("boxes_right", "Hall", [0, 0, 0.5, 0.6])
    r = owner.raw("GET", f"/api/frame/{f}")
    assert r.headers["content-type"] == "image/jpeg" and "immutable" in r.headers["cache-control"]
    owner.do("frame_fix", frame=str(f), boxes=[["carton", 0.1, 0.1, 0.4, 0.5], ["carton", 0.4, 0.1, 0.5, 0.5]])
    assert owner.get("/api/questions")["questions"] == []
    owner.do("frame_fix", 422, frame=str(f), boxes=[["thing", 0.1, 0.1, 0.4, 0.5]])


def test_more_questions_on_demand(owner, hall, server):
    from wi.jobs.worker import LANES, Worker

    hall.app.run("update wi.site set settings = '{\"questions_per_day\": 0}'")
    ids = {hall.happen("inside", match_state="matched", question=None) for _ in range(4)}
    owner.post("/api/questions/more")
    work = Worker(hall.worker, server.s, night=lambda: None)
    work.run_one(LANES["talk"])
    got = {q["movement"]["id"] for q in owner.get("/api/questions")["questions"]}
    assert got and got <= ids


# --- cases and their proof ----------------------------------------------------------------------------------------


def test_a_case_shows_everything_around_it(owner, boss, hall):
    m = hall.happen("out", match_state="unmatched", question=None)
    case = hall.worker.call("case_open", "out_without_dispatch", "movement", m, {"cartons": 1}, 5.0)
    key = str(case["id"] if isinstance(case, dict) else case)
    hall.worker.run("update wi.movement set match_type = 'case', match_id = %s where id = %s", (key, m))
    d = owner.do("dispatch_create", customer=hall.customer, lines=[{"product": hall.products["soap"], "pack": 48, "cartons": 1}])
    [t] = [x for x in owner.get("/api/todo")["items"] if x["type"] == "case"]
    assert (t["link"], t["kind"]) == (f"/check/{key}", "out_without_dispatch") and t["choices"]
    page = owner.get(f"/api/case/{key}")
    assert [x["id"] for x in page["movements"]] == [m] and page["movements"][0]["views"][0]["camera"] == "Door"
    assert [x["id"] for x in page["near"]["dispatches"]] == [d["id"]], "the record that was only made later"
    assert not any(w in str(page).lower() for w in ("thef", "steal", "suspicio"))
    boss.get(f"/api/case/{key}", 403)
    owner.do("case_close", 422, case=key, outcome="no such reason")
    owner.do("case_close", case=key, outcome=t["choices"][0]["code"], note="it was mine")
    assert owner.get("/api/todo")["n"] == 1  # the dispatch still waits for its yes
    [closed] = owner.get("/api/cases?state=closed")
    assert closed["note"] == "it was mine"


def test_the_video_plays_from_any_point_and_can_be_kept(owner, boss, hand, hall, server):
    m = hall.happen()
    clip = owner.get(f"/api/movement/{m}")["views"][0]["clip_id"]
    r = owner.raw("GET", f"/api/evidence/{clip}", headers={"Range": "bytes=256-511"})
    assert (r.status_code, r.headers["content-type"], len(r.content), r.headers["content-range"]) == (206, "video/mp4", 256, "bytes 256-511/10240")
    r = owner.raw("GET", f"/api/evidence/{clip}?save=1")
    assert 'attachment; filename="Door-20' in r.headers["content-disposition"]
    hand.get(f"/api/evidence/{clip}", 403)
    boss.put(f"/api/evidence/{clip}/keep", {"keep": True})
    assert owner.get(f"/api/evidence/{clip}/about")["keep"] is True
    boss.put(f"/api/evidence/{clip}/keep", {"keep": False}, 403)
    assert "Supervisor changed the recording “Door”: kept for good: No → Yes" in [e["text"] for e in owner.get("/api/events")]
    owner.put(f"/api/evidence/{clip}/keep", {"keep": False})
    # Any moment can be cut.
    end = now() - 30 * SECOND
    cut = owner.post("/api/evidence", {"camera": hall.cameras[1], "start": (end - 20 * SECOND).isoformat(), "end": end.isoformat()})
    assert cut["state"] == "wanted"
    assert owner.get(f"/api/evidence/{cut['id']}", 409)["message"] == "This clip is not ready yet."
    assert owner.post("/api/evidence", {"camera": hall.cameras[1], "start": end.isoformat(), "end": (end + dt.timedelta(hours=1)).isoformat()}, 422)["message"].startswith("Choose a time in the past")
    owner.post("/api/evidence", {"camera": str(uuid.uuid4()), "start": (end - 20 * SECOND).isoformat(), "end": end.isoformat()}, 404)
    hall.worker.run("update wi.evidence set state = 'expired', path = null where id = %s", (clip,))
    assert owner.get(f"/api/evidence/{clip}", 404)["message"] == "This recording is not kept any more."


def test_the_day_can_be_played_back(owner, hall):
    hall.make_it_afternoon()
    hall.happen("in", at=now() - 600 * SECOND)
    owner.do("shift_set", person=hall.people["hand"], on=True)
    day = owner.get("/api/now")["day"]
    film = owner.get(f"/api/replay/{day}")
    assert [(m["direction"], m["cartons"]) for m in film["moves"]] == [("in", 1)]
    assert any("Hand" in r["text"] for r in film["records"])
    page = owner.get("/api/now")
    assert [p["name"] for p in page["here"]] == ["Hand"] and page["feed"] and sum(p["seen_in"] for p in page["pulse"]) == 1
    assert (page["gate"]["seen_in"], page["gate"]["unsure"]) == (0, 1), "a guess is shown as a guess until somebody says yes"


def test_asking_the_assistant(owner, hand, hall):
    owner.do("stock_opening", product=hall.products["soap"], pack=48, cartons=5)
    said = owner.post("/api/ask", {"text": "how much soap do we have"})
    assert "240" in said["title"] and said["link"].startswith("/stock/")
    ur = owner.raw("POST", "/api/ask", json={"text": "how much soap do we have"}, headers={"X-Lang": "ur"}).json()
    assert "240" in ur["title"] and ur["title"] != said["title"]
    no = hand.post("/api/ask", {"text": "how much do I owe Karachi Traders"})
    assert "Rs" not in str(no["lines"])
    found = owner.get("/api/search?q=soap today")
    assert found["hits"] or found["found"]


# --- people, rights and settings ---------------------------------------------------------------------------------------


def test_people_and_what_they_may_do(owner, boss, hand, world):
    made = owner.do("person_save", name="Bilal", role="worker", phone="0301 7654321", badge=7, pin="5931")
    page = owner.get("/api/people")
    bilal = next(p for p in page["people"] if p["name"] == "Bilal")
    assert (bilal["phone"], bilal["badge_tag"], bilal["here"]) == ("+923017654321", 7, False)
    boss.get("/api/people", 403)
    assert owner.do("person_save", 409, name="Umar", role="worker", badge=7, pin="5931")
    assert len(owner.raw("GET", "/api/print/badges").content) > 1000
    own = hand.get(f"/api/person/{world.people['hand']}")
    assert own["devices"][0]["device"] == "test phone" and own["events"] is not None
    hand.get(f"/api/person/{made['id']}", 403)
    rights = owner.get("/api/rights")
    assert "stock.count" in rights["may"]["worker"] and "stock.adjust" not in rights["may"]["worker"]
    assert {"name": "stock.adjust", "changes_total": True} in rights["actions"]
    owner.do("permission_set", role="supervisor", action="finance.view", allowed=True)
    assert boss.get("/api/reports/money")
    owner.do("permission_set", role="supervisor", action="finance.view", allowed=False)
    boss.get("/api/reports/money", 403)
    # Somebody who left is signed out everywhere and does not appear at the door.
    owner.do("person_save", id=world.people["hand"], name="Hand", role="worker", active=False)
    hand.get("/api/me", 401)
    assert "Hand" not in [p["name"] for p in owner.get("/api/door")["people"]]
    assert [p["name"] for p in owner.get("/api/people")["left"]] == ["Hand"]


def test_reports_with_and_without_money(owner, boss, world):
    owner.do("stock_opening", product=world.products["soap"], pack=48, cartons=5)
    day = owner.get("/api/now")["day"]
    full, short = owner.get(f"/api/reports/day/{day}"), boss.get(f"/api/reports/day/{day}")
    assert "value_paisa" in full["stock"] and short["stock"]["value_paisa"] is None and short["bills"] == []
    assert full["seal"]["short"] and full["lines"]
    assert len(owner.get("/api/reports/flow")) == 30
    assert owner.get("/api/reports/money")["before"] is not None
    owner.get("/api/reports/flow?first=2026-12-20&last=2026-12-01", 422)
    owner.get("/api/reports/day/yesterday", 422)


def test_the_settings_of_the_warehouse(owner, boss):
    have = owner.get("/api/site")
    assert have["options"] == {"questions_per_day": 15, "grace_minutes": 10, "learning": "on", "summary": "on", "whatsapp_pictures": "on"}
    boss.get("/api/site", 403)
    new = owner.put("/api/site", {**have, "work_start": "09:30", "work_end": "20:00", "work_days": [6, 1, 2, 3, 3], "options": {"questions_per_day": 5, "learning": "off"}})
    assert (new["work_start"], new["work_days"], new["options"]["questions_per_day"], new["options"]["learning"], new["options"]["summary"]) == ("09:30", [1, 2, 3, 6], 5, "off", "on")
    text = next(e["text"] for e in owner.get("/api/events") if e["kind"] == "settings_changed")
    assert "opens at: " in text and "→ 09:30" in text and "working days: " in text and "Mon, Tue, Wed, Sat" in text and "questions a day: 15 → 5" in text and "learning: on → off" in text
    assert owner.get("/api/learning")["on"] is False
    n = len(owner.get("/api/events"))
    owner.put("/api/site", new)
    assert len(owner.get("/api/events")) == n
    owner.put("/api/site", {**new, "timezone": "Mars/Base"}, 422)
    owner.put("/api/site", {**new, "work_days": [8]}, 422)
    owner.put("/api/site", {**new, "options": {"admin": "on"}}, 422)


def test_learning_is_open_about_itself(owner, hall):
    for i in range(6):
        m = hall.happen(question="audit" if i < 4 else "unsure")
        [q] = owner.get("/api/questions")["questions"]
        owner.do("question_answer", question=q["id"], answer="no" if i == 0 else "yes")
        assert q["movement"]["id"] == m
    page = owner.get("/api/learning")
    assert (page["checks"]["n"], page["checks"]["right"]) == (4, 3), "only questions chosen by chance measure how often it is right"
    assert page["tasks"]["carry"]["labels"] == {"answers": 6, "yes": 5, "no": 1, "people": 1}
    assert page["month"]["answered"] == 6 and page["cameras"][0]["name"] == "Door"


def test_the_health_of_this_computer(owner, world, hall):
    page = owner.get("/api/system")
    assert page["programs"]["worker"] == {"ok": False, "at": None}
    assert page["disk"]["total"] > page["disk"]["free"] > 0 and page["memory"]["total"] > 0
    assert (page["whatsapp"]["on"], page["cloud"]["on"], page["push"], page["cloud"]["used"]) == (False, False, False, 0)
    hall.worker.run("insert into wi.bookmark (name, at) values ('worker', extract(epoch from now())::bigint) on conflict (name) do update set at = excluded.at")
    assert owner.get("/api/system")["programs"]["worker"]["ok"] is True
    seal = owner.get("/api/system/seal")
    assert seal["whole"] is True and seal["records"] > 3 and len(seal["seal"]["hash"]) == 64
    # Somebody with full access to the database changes an old record.
    with world.admin.tx() as tx:
        tx.run("alter table wi.event disable trigger all")
        tx.run("update wi.event set data = data || '{\"x\": 1}' where id = (select min(id) from wi.event)")
        tx.run("alter table wi.event enable trigger all")
    seal = owner.get("/api/system/seal")
    assert seal["whole"] is False and seal["broken_at"] == world.app.value("select min(id) from wi.event")


def test_notices_on_the_phone(world, tmp_path):
    sub = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "B" * 87, "auth": "A" * 22}, "expirationTime": None}
    with web(world, tmp_path) as client:
        assert Phone(client, world.owner).post("/api/push", sub, 409)["message"] == "Notices are not set up on this computer."
    with web(world, tmp_path, push_public_key="B" * 87, push_private_key="x" * 43) as client:
        me = Phone(client, world.owner)
        assert me.get("/api/me")["on"]["push"] == "B" * 87
        me.post("/api/push", sub)
        me.post("/api/push", sub)
        assert world.admin.all("select person_id, endpoint from wi.push_subscription") == [{"person_id": uuid.UUID(world.people["owner"]), "endpoint": sub["endpoint"]}]
        me.post("/api/push", {**sub, "endpoint": "https://10.0.0.1/admin"}, 422)
        me.post("/api/push", {**sub, "endpoint": "http://fcm.googleapis.com/x"}, 422)
        me.post("/api/push", {**sub, "endpoint": "https://evil-fcm.googleapis.com.example/x"}, 422)
        me.post("/api/push/test")
        assert me.get("/api/notices")[0]["title"]
        assert me.post("/api/notices/read") == 1
        Phone(client, world.hand).post("/api/push/off", {"endpoint": sub["endpoint"]})
        assert world.admin.value("select count(*) from wi.push_subscription") == 1, "nobody can switch off the phone of another"
        me.post("/api/push/off", {"endpoint": sub["endpoint"]})
        assert world.admin.value("select count(*) from wi.push_subscription") == 0
