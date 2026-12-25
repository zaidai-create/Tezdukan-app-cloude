"""What the cameras saw next to what people recorded. Everything runs with the camera process's own
database role, which cannot touch stock."""

from __future__ import annotations

import datetime as dt
import random
import uuid

import pytest

from wi.core.matching import (
    RULES,
    gate_check,
    look_for_missing,
    match_label,
    match_movement,
    match_presence,
    match_window,
    plan_counts,
    sweep,
)

MIN = dt.timedelta(minutes=1)


@pytest.fixture
def w(world):
    world.app.call("stock_opening", world.owner, world.products["soap"], 48, 60, 100)
    world.app.call("stock_opening", world.owner, world.products["tea"], 24, 20, 0)
    world.camera = world.app.insert("camera", {"name": "Door", "main_url": "x", "sub_url": "y", "is_gate": True, "gate_line": {"a": [0, 0], "b": [1, 1], "inside": [1, 0]}})["id"]
    return world


def now():
    return dt.datetime.now(dt.UTC)


def seen(w, direction="out", ago=1.0, verdict="auto_yes", **more):
    at = now() - ago * MIN
    zones = {"out": ("rack a", "gate"), "in": ("gate", "receiving"), "inside": ("rack a", "rack b")}[direction]
    row = {"started_at": at, "ended_at": at + dt.timedelta(seconds=6), "direction": direction, "score": 0.9, "verdict": verdict,
           "from_zone_id": w.zones[zones[0]], "to_zone_id": w.zones[zones[1]], **more}
    return w.worker.insert("movement", row)["id"]


def match(w, movement, later=0.0):
    with w.worker.tx() as tx:
        return match_movement(tx, movement, now() + later * MIN)


def window(w, kind, record, later=0.0):
    with w.worker.tx() as tx:
        return match_window(tx, kind, record, now() + later * MIN)


def movement(w, m):
    return w.app.one("select * from wi.movement where id = %s", (m,))


def cases(w, state="open"):
    return w.app.all('select * from wi."case" where state = %s order by opened_at', (state,))


def dispatch(w, cartons=5, load=0, close=False, product="soap", pack=48):
    d = w.app.call("dispatch_create", w.owner, w.customer, [{"product": w.products[product], "pack": pack, "cartons": cartons}])["id"]
    w.app.call("dispatch_authorise", w.owner, d)
    if load:
        w.app.call("dispatch_load_count", w.hand, d, w.products[product], pack, load, 0)
    if close:
        w.app.call("dispatch_close", w.owner if load != cartons else w.hand, d)
    return d


def test_goods_leaving_with_an_approved_dispatch_are_explained(w):
    d = dispatch(w)
    m = seen(w)
    assert match(w, m) == "matched"
    row = movement(w, m)
    assert (row["match_type"], row["match_id"]) == ("dispatch", d)
    assert cases(w) == []


def test_nobody_is_asked_before_the_record_had_time_to_be_made(w):
    m = seen(w)
    assert match(w, m) == "open"
    assert cases(w) == []
    job = w.app.one("select * from wi.job where kind = 'match_movement'")
    assert job["run_at"] > now() + 8 * MIN, "looks again after the waiting time"


def test_goods_leaving_without_a_record_become_one_case(w):
    ms = [seen(w, ago=20 - i) for i in range(4)]
    for m in ms:
        assert match(w, m) == "unmatched"
    [k] = cases(w)
    assert (k["kind"], k["data"]["movements"], k["data"]["cartons"]) == ("out_without_dispatch", 4, 4)
    # One of them was not a movement at all.
    w.app.call("movement_review", w.owner, ms[0], "no")
    assert cases(w)[0]["data"]["movements"] == 3
    # The dispatch is written down late. The owner approved it, so the goods are accounted for.
    d = dispatch(w)
    assert window(w, "dispatch", d) == 3
    assert cases(w) == []
    assert cases(w, "closed")[0]["outcome"] == "record_found"
    assert {movement(w, m)["match_state"] for m in ms[1:]} == {"matched"}


def test_an_unsure_movement_waits_for_the_owners_yes(w):
    m = seen(w, ago=20, verdict="pending")
    assert match(w, m) == "unmatched"
    assert cases(w) == [], "a guess does not open a case"
    w.app.call("movement_review", w.owner, m, "yes")
    assert match(w, m) == "unmatched"
    assert [k["kind"] for k in cases(w)] == ["out_without_dispatch"]


def test_closing_a_case_explains_all_its_movements(w):
    ms = [seen(w, ago=15 - i) for i in range(3)]
    for m in ms:
        match(w, m)
    w.app.call("case_close", w.owner, cases(w)[0]["id"], "empty_cartons", "Sold to the scrap dealer")
    assert {movement(w, m)["match_state"] for m in ms} == {"explained"}
    assert match(w, ms[0]) == "explained", "it is not brought up again"


def labelled(w, product="soap", pack=48):
    [code] = w.labels(1)
    return w.app.call("carton_label", w.owner, code, w.products[product], pack, w.zones["rack a"])


def test_a_carton_whose_label_was_read_must_be_on_the_dispatch(w):
    good, other = labelled(w), labelled(w)
    d = w.app.call("dispatch_create", w.owner, w.customer, [{"product": w.products["soap"], "pack": 48, "cartons": 1}])["id"]
    w.app.call("dispatch_authorise", w.owner, d)
    w.app.call("dispatch_load_carton", w.hand, d, good["code"])
    a, b = seen(w, carton_id=good["id"]), seen(w, carton_id=other["id"], ago=0.5)
    assert match(w, a) == "matched"
    assert match(w, b, later=15) == "open", "loading is still going on: it may be scanned in a moment"
    w.app.call("dispatch_close", w.hand, d)
    assert match(w, b, later=15) == "unmatched"
    [k] = cases(w)
    assert (k["kind"], k["data"]["carton"], k["data"]["pieces"]) == ("out_without_dispatch", other["code"], 48)
    links = w.app.all("select l.type from wi.event_link l join wi.event e on e.id = l.event_id where e.kind = 'case_opened'")
    assert {"carton", "product", "movement", "case"} <= {x["type"] for x in links}, "the case can be found from the carton and the product"


def test_goods_coming_in(w):
    m = seen(w, "in", ago=30)
    assert match(w, m) == "unmatched"
    assert [k["kind"] for k in cases(w)] == ["in_without_delivery"]
    r = w.app.call("receiving_open", w.hand, w.supplier)["id"]
    w.app.call("receiving_count", w.hand, r, w.products["soap"], 48, 1)
    w.app.call("receiving_done", w.hand, r)
    w.app.call("receiving_verify", w.owner, r)
    assert w.app.one("select 1 from wi.job where kind = 'match_window'")
    window(w, "receiving", r)
    assert movement(w, m)["match_type"] == "receiving"
    assert cases(w) == []


def test_a_return_from_a_customer_explains_goods_coming_in(w):
    w.app.call("stock_return", w.owner, "in", w.products["soap"], 48, "Wrong size", 48, None, w.customer)
    m = seen(w, "in", ago=20)
    assert match(w, m) == "matched"
    assert movement(w, m)["match_type"] == "return"


def test_a_carton_brought_to_the_opening_table(w):
    a = seen(w, "inside", ago=2, to_zone_id=w.zones["table"])
    assert match(w, a) == "open"
    w.app.call("bulk_open", w.hand, w.products["soap"], 48, 1)
    assert match(w, a) == "matched"
    b = seen(w, "inside", ago=120, to_zone_id=w.zones["table"])
    assert match(w, b) == "unmatched"
    assert [k["kind"] for k in cases(w)] == ["opening_without_record"]


def test_carrying_about_inside_needs_no_paper(w):
    assert match(w, seen(w, "inside", ago=60)) == "not_needed"
    assert match(w, seen(w, "out", ago=60, verdict="auto_no")) == "not_needed"
    assert cases(w) == []


def presence(w, start, minutes=3.0, people=1):
    at = now() + start * MIN
    return w.worker.insert("presence", {"camera_id": w.camera, "zone_id": w.zones["rack a"], "from_at": at, "to_at": at + minutes * MIN, "people": people, "after_hours": True})["id"]


def test_one_question_for_a_whole_visit_at_night(w):
    presence(w, -60)
    presence(w, -50, people=2)
    with w.worker.tx() as tx:
        assert match_presence(tx) == 2
    [k] = cases(w)
    assert (k["kind"], k["data"]["visits"], k["data"]["people"]) == ("after_hours", 2, 2)
    clips = w.app.all("select e.* from wi.evidence e join wi.evidence_link l on l.evidence_id = e.id where l.id = %s", (k["id"],))
    assert [c["state"] for c in clips] == ["wanted", "wanted"]
    assert all(c["keep"] for c in clips)
    w.app.call("case_close", w.owner, k["id"], "it_was_me")
    presence(w, -30)
    with w.worker.tx() as tx:
        match_presence(tx)
    assert cases(w) == [], "the owner already answered for this visit"
    presence(w, 300)
    with w.worker.tx() as tx:
        match_presence(tx)
    assert len(cases(w)) == 1, "hours later is a new visit"


def test_a_label_seen_after_the_carton_left(w):
    c = labelled(w)
    d = w.app.call("dispatch_create", w.owner, w.customer, [{"product": w.products["soap"], "pack": 48, "cartons": 1}])["id"]
    w.app.call("dispatch_authorise", w.owner, d)
    w.app.call("dispatch_load_carton", w.hand, d, c["code"])
    w.app.call("dispatch_close", w.hand, d)
    with w.worker.tx() as tx:
        match_label(tx, c["id"], w.camera, now() + 5 * MIN)
    assert cases(w) == [], "still standing at the door for a moment"
    with w.worker.tx() as tx:
        match_label(tx, c["id"], w.camera, now() + 60 * MIN)
    [k] = cases(w)
    assert (k["kind"], k["data"]["carton"]) == ("carton_seen_after_dispatch", c["code"])


def finished(w, kind, recorded, saw, unsure=0):
    if kind == "dispatch":
        record = dispatch(w, recorded, recorded, close=True, product="soap")
    else:
        record = w.app.call("receiving_open", w.hand, w.supplier)["id"]
        w.app.call("receiving_count", w.hand, record, w.products["soap"], 48, recorded)
        w.app.call("receiving_done", w.hand, record)
        w.app.call("receiving_verify", w.owner, record)
    way = "out" if kind == "dispatch" else "in"
    for i in range(saw + unsure):
        seen(w, way, ago=2, verdict="auto_yes" if i < saw else "pending", match_state="matched", match_type=kind, match_id=record)
    with w.worker.tx() as tx:
        return gate_check(tx, kind, record), record


def test_more_goods_leaving_than_recorded(w):
    row, _ = finished(w, "dispatch", 4, 5)
    assert row["unusual"] is False, "one more may be a carton carried twice"
    row, d = finished(w, "dispatch", 4, 8)
    assert row["unusual"] is True
    [k] = cases(w)
    assert (k["kind"], k["subject_id"], k["data"]["recorded"], k["data"]["seen"]) == ("gate_difference", d, 4, 8)


def test_what_is_usual_is_learned_from_earlier_deliveries(w):
    for i in range(8):
        w.worker.insert("gate_check", {"subject_type": "receiving", "subject_id": uuid.uuid4(),
                                       "from_at": now(), "to_at": now(), "recorded": 20, "seen": 14 + i % 3, "unsure": 0, "likely": 14 + i % 3, "blind_minutes": 0}, "at")
    row, _ = finished(w, "receiving", 20, 14)
    assert row["usual"] == pytest.approx(0.75, abs=0.01)
    assert row["unusual"] is False, "a trolley hides some cartons every time"
    row, _ = finished(w, "receiving", 20, 6)
    assert row["unusual"] is True


def test_the_day_the_model_starts_to_decide_alone_is_no_reason_to_ask(w):
    """At first a person has to confirm everything, later the model is trusted. The same goods at the same
    gate must not look like more goods."""
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 200, 0)
    for _ in range(8):
        row, _ = finished(w, "dispatch", 10, 0, unsure=7)
        assert row["unusual"] is False
    row, _ = finished(w, "dispatch", 10, 7)
    assert (row["unusual"], cases(w)) == (False, [])
    row, _ = finished(w, "dispatch", 10, 13)
    assert row["unusual"] is True


def test_no_judgement_while_the_gate_camera_was_off(w):
    w.worker.insert("camera_gap", {"camera_id": w.camera, "status": "offline", "from_at": now() - 30 * MIN})
    row, _ = finished(w, "dispatch", 4, 9)
    assert row["blind_minutes"] >= 1
    assert (row["unusual"], cases(w)) == (False, [])


def test_choosing_what_to_count(w):
    for _ in range(3):
        w.app.call("bulk_open", w.hand, w.products["soap"], 48, 1)
    with w.worker.tx() as tx:
        first = plan_counts(tx, 2, dice=random.Random(1))
        assert len(first) == 2
        assert plan_counts(tx, 2) == [], "two are still waiting"
        assert len(plan_counts(tx, 5)) == 1, "nothing is asked twice"
    waiting = w.app.all("select * from wi.stock_count")
    assert {r["expected"] for r in waiting} == {None}, "the expected number is not in the request"


def test_a_label_that_is_no_longer_seen(w):
    c = labelled(w)
    w.worker.insert("camera_health", {"camera_id": w.camera, "status": "ok"}, "camera_id")
    w.admin.run("update wi.carton set zone_at = now() - interval '20 days' where id = %s", (c["id"],))
    for day in range(5, 11):
        at = now() - dt.timedelta(days=day)
        w.worker.insert("tag_sighting", {"camera_id": w.camera, "at": at, "family": "tagStandard41h12", "tag": c["tag"], "carton_id": c["id"]})
        w.worker.call("carton_seen", c["id"], w.camera, w.zones["rack a"], at)
    with w.worker.tx() as tx:
        assert look_for_missing(tx) == 1
    assert [k["kind"] for k in cases(w)] == ["carton_not_seen"]
    assert w.app.value("select reason from wi.stock_count") == "not_seen"
    with w.worker.tx() as tx:
        match_label(tx, c["id"], w.camera, now())
    assert cases(w) == []


def test_movements_left_over_after_a_power_cut(w):
    m = seen(w, ago=200)
    with w.worker.tx() as tx:
        assert sweep(tx) == 1
    assert movement(w, m)["match_state"] == "unmatched"


def test_where_a_carton_is_now(w):
    c = labelled(w)
    place = lambda: w.app.one("select place_name, place_from from wi.carton_now where id = %s", (c["id"],))  # noqa: E731
    assert place() == {"place_name": "rack a", "place_from": "person"}
    w.worker.call("carton_seen", c["id"], w.camera, w.zones["rack b"], now() + MIN)
    assert place() == {"place_name": "rack b", "place_from": "camera"}
    assert w.app.value("select zone_id from wi.carton where id = %s", (c["id"],)) == c["zone_id"], "the person's record is untouched"
    assert RULES.grace == 10 * MIN



def test_somebody_who_tries_it_out_is_told_at_once(w):
    """`wi start` sets the waiting time to zero: in front of visitors ten minutes are too long."""
    m = seen(w, ago=0.2)
    assert match(w, m) == "open", "a busy gate gives the record ten minutes"
    w.app.run("""update wi.site set settings = settings || '{"grace_minutes": 0}'""")
    assert match(w, m) == "unmatched"
    assert [c["kind"] for c in cases(w)] == ["out_without_dispatch"]
    # Approving it afterwards still explains it, and the case closes by itself.
    d = dispatch(w)
    assert window(w, "dispatch", d) == 1
    assert cases(w) == [] and movement(w, m)["match_state"] == "matched"
