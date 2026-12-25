"""What cameras and models may write, and that only a person's answer becomes a training label."""

from __future__ import annotations

import datetime as dt
import json

import pytest

from wi.db import RuleError

NOW = dt.datetime(2026, 12, 1, 9, 0, tzinfo=dt.UTC)


def refused(code):
    return pytest.raises(RuleError, check=lambda e: e.code == code)


def camera(w, name="Gate"):
    return w.app.one("insert into wi.camera (name, main_url, sub_url, is_gate) values (%s, 'x', 'y', true) returning id", (name,))["id"]


def movement(w, score=0.6, **more):
    return w.worker.insert("movement", {"started_at": NOW, "ended_at": NOW + dt.timedelta(seconds=4), "score": score, "direction": "out", **more})["id"]


def ask(w, subject, kind="is_movement", **data):
    return w.worker.insert("question", {"kind": kind, "subject_id": subject, "reason": "unsure", "priority": 1.0, "data": data})["id"]


def facts(w):
    return w.app.all("select * from wi.label_fact where replaced_by is null order by created_at")


def test_a_prediction_is_never_a_label(world):
    for score, verdict in ((0.99, "auto_yes"), (0.01, "auto_no"), (0.5, "pending")):
        movement(world, score, verdict=verdict)
    assert facts(world) == []


@pytest.mark.parametrize("verdict", ["yes", "no", "unsure"])
def test_a_model_cannot_write_a_persons_verdict(world, verdict):
    with refused("WI002"):
        movement(world, verdict=verdict, answered_by=world.people["owner"], answered_at=NOW)
    m = movement(world)
    with refused("WI002"):
        world.worker.run("update wi.movement set verdict = %s, answered_by = %s where id = %s", (verdict, world.people["owner"], m))


def test_the_learning_process_cannot_answer_or_label(world):
    m = movement(world)
    q = ask(world, m)
    for call in (("question_answer", world.owner, q, "yes"), ("question_answer_by_phone", "+923001112233", q, "yes"), ("movement_review", world.owner, m, "yes")):
        with pytest.raises(Exception, match="permission denied"):
            world.worker.call(*call)
    with pytest.raises(Exception, match="permission denied"):
        world.worker.run("update wi.question set answer = 'yes', answered_by = %s, answered_at = now() where id = %s", (world.people["owner"], q))
    with pytest.raises(Exception, match="permission denied"):
        world.worker.insert("label_fact", {"task": "carry", "subject_type": "movement", "subject_id": m, "value": True, "person_id": world.people["owner"]})


def test_yes_confirms_labels_and_asks_for_a_match(world):
    m = movement(world)
    q = ask(world, m)
    world.app.call("question_answer", world.owner, q, "yes")
    row = world.app.one("select * from wi.movement where id = %s", (m,))
    assert row["verdict"] == "yes" and str(row["answered_by"]) == world.people["owner"]
    [f] = facts(world)
    assert f["value"] is True and str(f["person_id"]) == world.people["owner"] and f["question_id"] == q
    kinds = [j["kind"] for j in world.app.all("select kind from wi.job")]
    assert "match_movement" in kinds and "learn_check" in kinds


def test_no_closes_what_was_opened_about_it(world):
    m, other = movement(world), movement(world)
    case = world.worker.call("case_open", "out_without_dispatch", "movement", m, {"movements": 2}, 5.0, {})
    world.worker.run("update wi.movement set match_state = 'unmatched', match_type = 'case', match_id = %s", (case,))
    world.app.call("question_answer", world.owner, ask(world, m), "no")
    assert world.app.one('select state, data->\'movements\' n from wi."case"') == {"state": "open", "n": 1}, "the other one is still unexplained"
    world.app.call("question_answer", world.owner, ask(world, other), "no")
    assert world.app.one('select state, outcome from wi."case"') == {"state": "closed", "outcome": "not_a_movement"}
    assert world.app.one("select match_state from wi.movement")["match_state"] == "not_needed"
    assert [f["value"] for f in facts(world)] == [False, False]


def test_not_sure_teaches_nothing(world):
    m = movement(world)
    world.app.call("question_answer", world.owner, ask(world, m), "unsure")
    assert facts(world) == []


def test_changing_an_answer_replaces_the_label(world):
    m = movement(world)
    world.app.call("question_answer", world.owner, ask(world, m), "yes")
    world.app.call("movement_review", world.owner, m, "no")
    assert [f["value"] for f in facts(world)] == [False]
    assert world.app.value("select count(*) from wi.label_fact") == 2, "the first answer stays on record"
    with refused("WI002"):
        world.worker.run("update wi.movement set verdict = 'auto_yes', answered_by = null, answered_at = null where id = %s", (m,))


def test_two_people_answering_at_once(world):
    q = ask(world, movement(world))
    world.app.call("question_answer", world.owner, q, "yes")
    world.app.call("question_answer", world.supervisor, q, "yes")
    with refused("WI004"):
        world.app.call("question_answer", world.supervisor, q, "no")
    assert len(facts(world)) == 1


def test_a_worker_may_not_judge_movements(world):
    with refused("WI002"):
        world.app.call("question_answer", world.hand, ask(world, movement(world)), "no")


def test_an_answer_by_whatsapp_needs_a_known_number(world):
    q = ask(world, movement(world))
    with refused("WI002"):
        world.app.call("question_answer_by_phone", "+923009999999", q, "yes")
    world.app.call("question_answer_by_phone", "+923001112233", q, "yes")
    assert world.app.one("select answered_via from wi.question")["answered_via"] == "whatsapp"


def test_a_question_is_asked_once_until_answered(world):
    m = movement(world)
    ask(world, m)
    with pytest.raises(Exception, match="question_once"):
        ask(world, m)


def test_a_withdrawn_question_cannot_be_answered(world):
    q = ask(world, movement(world))
    world.worker.run("update wi.question set withdrawn_at = now() where id = %s", (q,))
    with refused("WI004"):
        world.app.call("question_answer", world.owner, q, "yes")


def test_boxes_are_labels_only_after_a_person_looked(world):
    cam = camera(world)
    frame = world.worker.insert("frame", {"camera_id": cam, "at": NOW, "path": "f.jpg", "width": 10, "height": 10, "boxes": [["carton", 0.9, 0, 0, 1, 1]]})["id"]
    assert facts(world) == []
    world.app.call("question_answer", world.owner, ask(world, frame, "boxes_right"), "no")
    assert [(f["task"], f["value"]) for f in facts(world)] == [("detector", False)]
    for wrong in ([["carton", 1, 0.1, 0.1, 0.4, 0.5]], [["shoe", 0.1, 0.1, 0.4, 0.5]], [["carton", 0.4, 0.1, 0.1, 0.5]], [["carton", 0.1, 0.1, 0.4, 1.5]], ["carton"], [["carton", "0.1", 0.1, 0.4, 0.5]]):
        with refused("WI005"):
            world.app.call("frame_fix", world.owner, frame, json.dumps(wrong))
    world.app.call("frame_fix", world.owner, frame, json.dumps([["carton", 0.1, 0.1, 0.4, 0.5]]))
    assert [(f["task"], f["value"]) for f in facts(world)] == [("detector", True)]
    assert world.app.one("select boxes from wi.frame")["boxes"] == [["carton", 1, 0.1, 0.1, 0.4, 0.5]]


def test_a_product_guess_becomes_a_fact_only_with_a_yes(world):
    ev = world.app.insert("evidence", {"kind": "photo", "state": "ready", "path": "p.jpg"})["id"]
    photo = world.app.insert("product_photo", {"evidence_id": ev, "features": b"\0"})["id"]
    world.app.call("question_answer", world.owner, ask(world, photo, "is_product", product=world.products["soap"]), "no")
    assert world.app.one("select product_id from wi.product_photo")["product_id"] is None
    world.app.call("question_answer", world.owner, ask(world, photo, "is_product", product=world.products["tea"]), "yes")
    assert str(world.app.one("select product_id from wi.product_photo")["product_id"]) == world.products["tea"]


def test_explaining_a_movement_closes_its_case(world):
    m = movement(world, 0.98, verdict="auto_yes")
    case = world.worker.call("case_open", "out_without_dispatch", "movement", m, {}, 5.0, {})
    world.worker.run("update wi.movement set match_state = 'unmatched', match_type = 'case', match_id = %s", (case,))
    world.app.call("movement_explain", world.owner, m, None, None, "Empty cartons to the scrap dealer", world.people["hand"])
    row = world.app.one("select match_state, person_from, person_id from wi.movement")
    assert row["match_state"] == "explained" and row["person_from"] == "person"
    assert world.app.one('select outcome from wi."case"')["outcome"] == "explained"


def test_going_back_to_an_earlier_model(world):
    def model(version, status):
        return world.worker.insert("model", {"task": "carry", "version": version, "status": status, "origin": "factory", "path": "p", "sha256": b"\1"})["id"]

    old, new = model(1, "retired"), model(2, "active")
    with refused("WI002"):
        world.app.call("model_rollback", world.supervisor, old, "worse")
    world.app.call("model_rollback", world.owner, old, "too many wrong questions")
    rows = {r["version"]: r["status"] for r in world.app.all("select version, status from wi.model")}
    assert rows == {1: "active", 2: "retired"} and new
    assert world.app.one("select decision, person_id from wi.model_decision")["decision"] == "rolled_back"


def test_presence_has_no_name_unless_a_badge_was_read(world):
    cam = camera(world)
    row = world.worker.insert("presence", {"camera_id": cam, "zone_id": world.zones["table"], "from_at": NOW, "to_at": NOW, "people": 2})
    assert row["person_id"] is None


def test_the_free_message_count_ignores_failed_and_incoming(world):
    for outgoing, state in ((True, "sent"), (True, "delivered"), (True, "failed"), (True, "held"), (False, "received")):
        world.app.insert("wa_message", {"outgoing": outgoing, "phone": "+92300", "kind": "text", "state": state})
    assert world.app.call("wa_used", dt.date.today()) == 2
