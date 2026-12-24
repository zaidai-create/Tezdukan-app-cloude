"""Reports add up to the records they come from, and every record can be found together with its video."""

from __future__ import annotations

import datetime as dt

import pytest

from wi.core import proof, reports, search
from wi.core.clock import today
from wi.core.notify import tell_new
from wi.core.when import Span

UTC = dt.UTC
SECOND = dt.timedelta(seconds=1)


def now():
    return dt.datetime.now(UTC)


@pytest.fixture
def w(world):
    """One working day: a bill of 5 cartons of which 4 came, two cartons sent, one opened."""
    w = world
    w.site = reports.site_of(w.app)
    soap, tea = w.products["soap"], w.products["tea"]
    with w.app.tx() as tx:
        w.door = str(tx.insert("camera", {"name": "Door", "main_url": "x", "sub_url": "y", "is_gate": True})["id"])
        w.table = str(tx.insert("camera", {"name": "Table", "main_url": "x", "sub_url": "z"})["id"])
        for camera, zone in ((w.door, "gate"), (w.door, "receiving"), (w.table, "table")):
            tx.run("insert into wi.camera_zone (camera_id, zone_id, shape) values (%s, %s, '[[0.1,0.1],[0.9,0.1],[0.9,0.9],[0.1,0.9]]')", (camera, w.zones[zone]))
    with w.worker.tx() as tx:
        for camera in (w.door, w.table):
            tx.run("insert into wi.camera_health (camera_id, status, since, checked_at) values (%s, 'ok', now(), now())", (camera,))
        tell_new(tx)
    w.app.call("stock_opening", w.owner, soap, 48, 60, 80)
    w.a, w.b = w.labels(2)
    w.app.call("carton_label", w.hand, w.a, soap, 48, w.zones["rack a"])
    with w.app.tx() as tx:
        w.bill = str(tx.insert("invoice", {"supplier_id": w.supplier, "number": "KT-77", "invoice_date": today(w.site), "total_paisa": 1200_00}, "id")["id"])
        tx.insert("invoice_line", {"invoice_id": w.bill, "pos": 1, "description": "Tea 24", "product_id": tea, "product_from": "person", "cartons": 5, "pack_size": 24, "rate_paisa": 10_00, "amount_paisa": 1200_00})
    w.app.call("invoice_confirm", w.owner, w.bill)
    w.r = str(w.app.call("receiving_open", w.hand, w.supplier, w.bill, "LEA-1234")["id"])
    w.app.call("receiving_label", w.hand, w.r, w.b, tea, 24)
    w.app.call("receiving_count", w.hand, w.r, tea, 24, 4)
    w.app.call("receiving_done", w.hand, w.r)
    w.app.call("receiving_verify", w.owner, w.r)
    w.d = str(w.app.call("dispatch_create", w.owner, w.customer, [{"product": soap, "pack": 48, "cartons": 2}])["id"])
    w.app.call("dispatch_authorise", w.owner, w.d)
    w.app.call("dispatch_load_count", w.hand, w.d, soap, 48, 2, 0)
    w.app.call("dispatch_close", w.hand, w.d)
    w.app.call("carton_open", w.hand, w.a)
    w.app.call("carton_take", w.hand, w.a, 5)
    return w


def moved(w, direction, cartons=1, verdict="auto_yes", at=None, **more):
    at = at or now()
    return str(w.worker.insert("movement", {"started_at": at, "ended_at": at + 5 * SECOND, "direction": direction, "from_zone_id": w.zones["rack a"], "to_zone_id": w.zones["gate"], "cartons": cartons, "score": 0.9, "verdict": verdict, **more}, "id")["id"])


# --- one day --------------------------------------------------------------------------------------------


def test_the_day_adds_up(w):
    moved(w, "in", 3)
    moved(w, "out", 2)
    moved(w, "out", 1, "auto_no")
    w.worker.run("insert into wi.camera_gap (camera_id, status, from_at, to_at) values (%s, 'offline', now() - interval '12 minutes', now())", (w.door,))
    r = reports.day(w.app, today(w.site), "en")
    assert [d["cartons"] for d in r["deliveries"]] == [4] and r["deliveries"][0]["differences"] == 1
    assert [d["cartons"] for d in r["dispatches"]] == [2] and r["dispatches"][0]["pieces"] == 96
    assert (r["inside"]["opened_cartons"], r["inside"]["taken_pieces"]) == (1, 5)
    assert (r["gate"]["seen_in"], r["gate"]["seen_out"]) == (3, 2)
    lines = reports.day_text(r, "en")
    assert lines[0] == "Came in: 4 cartons in 1 deliveries" and lines[1] == "Went out: 2 cartons in 1 dispatches"
    text = "\n".join(lines)
    assert "12 minutes" in text or "11 minutes" in text, "the report admits when nobody was watching"
    assert "Rs 1,200" in text and "Rs" not in "\n".join(reports.day_text(r, "en", money=False))
    assert not any("{" in x for lang in ("en", "ur") for x in reports.day_text(r, lang))


def test_an_empty_day_says_so(w):
    r = reports.day(w.app, dt.date(2020, 1, 1), "en")
    assert reports.day_text(r, "en")[:2] == ["No delivery was recorded", "No dispatch was recorded"] and r["seal"] is None


def test_the_seal_is_the_last_record_and_shows_later_changes(w):
    s = reports.seal(w.app, now())
    last = w.admin.one("select id, encode(hash, 'hex') as hash from wi.event order by id desc limit 1")
    assert s["short"] == f"{last['id']}-{last['hash'][:12]}"
    assert w.app.value("select wi.event_chain_broken_at()") is None
    w.admin.run("alter table wi.event disable trigger all")
    w.admin.run("""update wi.event set data = data || '{"cartons": 1}' where kind = 'dispatch_closed'""")
    assert w.app.value("select wi.event_chain_broken_at()") is not None


# --- stock and money ----------------------------------------------------------------------------------------


def test_stock_of_the_past_is_added_up_from_the_book(w):
    before = w.admin.value("select min(at) from wi.ledger_tx")
    assert reports.stock_at(w.app, before)["pieces"] == 0
    have = reports.stock_at(w.app, now())
    assert have["pieces"] == sum(r["pieces"] for r in reports.stock(w.app)) == 58 * 48 + 80 + 96
    assert have["value_paisa"] == 96 * 10_00 and have["without_price"] == 1
    m = reports.money(w.app, today(w.site), today(w.site))
    assert m["after"]["pieces"] - m["before"]["pieces"] == sum(f["pieces"] for f in m["flows"])
    assert m["billed_paisa"] == 1200_00 and m["owed_paisa"] == 1200_00 and m["claim_paisa"] == 240_00


def test_days_and_history_end_at_the_stock_of_today(w):
    days = reports.flow_by_day(w.app, today(w.site) - dt.timedelta(days=6), today(w.site))
    assert len(days) == 7 and days[-1]["pieces_out"] == 96 and all(d["pieces_in"] == 0 for d in days[:-1])
    history = reports.product_history(w.app, w.products["soap"], 10)
    assert len(history) == 11 and history[-1]["pieces"] == w.stock("soap")["pieces"] and history[0]["pieces"] == 0


def test_how_long_the_stock_lasts(w):
    w.admin.run("alter table wi.ledger_tx disable trigger all")
    w.admin.run("update wi.ledger_tx set at = now() - interval '14 days' where kind = 'opening'")
    [soap] = reports.stock(w.app, "s.product_id = %s", (w.products["soap"],))
    assert soap["used_pieces"] == 96 and soap["days_left"] == round((58 * 48 + 80) / (96 / 14))
    [tea] = reports.stock(w.app, "s.product_id = %s", (w.products["tea"],))
    assert tea["days_left"] is None, "nothing was sent, so nobody can say how long it lasts"
    assert not reports.low_stock(w.app)
    w.app.run("update wi.product set low_stock_pieces = 100 where id = %s", (w.products["tea"],))
    assert [r["name"] for r in reports.low_stock(w.app)] == ["Tea"]


def test_people_are_counted_not_judged(w):
    w.app.call("shift_set", w.owner, w.people["hand"], True)
    rows = {r["name"]: r for r in reports.people(w.app, now() - dt.timedelta(hours=1), now())}
    hand = rows["Hand"]
    assert hand["here"] and hand["scanned"] == 2 and hand["opened"] == 2 and hand["received"] == 3 and hand["loaded"] == 2
    assert not {"rank", "score", "rating"} & set(hand)


# --- finding things ----------------------------------------------------------------------------------------------


@pytest.mark.parametrize(("asked", "kinds"), [("KT-77", {"invoice"}), ("bill 77", {"invoice"}), ("kt77", {"invoice"}), ("soap", {"product"}), ("saop", set()), ("shampo", {"product"}), ("karachi", {"supplier"}), ("bismillah store", {"customer"}), ("rack a", {"zone"}), ("Hand", {"person"})])
def test_one_box_finds_everything(w, asked, kinds):
    found = search.search(w.app, asked)
    assert {t["type"] for t in found["hits"]} == kinds, found["hits"]


def test_codes_are_found_however_they_are_written(w):
    number = int(w.a[2:8])
    for text in (w.a, w.a.lower(), w.a.replace("-", " "), f"carton {w.a}", f"c{number}", f"C-{number}"):
        assert [t["name"] for t in search.search(w.app, text)["hits"]] == [w.a], text
    code = w.app.value("select code from wi.dispatch")
    assert [t["type"] for t in search.search(w.app, f"where is {code}")["hits"]] == ["dispatch"]


def test_a_cartons_whole_life(w):
    s = search.carton_story(w.app, w.a)
    kinds = [e["kind"] for e in s["story"]]
    assert kinds == ["carton_labelled", "carton_opened", "pieces_taken"] and s["state"] == "open" and s["contents"][0]["pieces"] == 43
    s = search.carton_story(w.app, w.b.lower())
    assert s["supplier"] == "Karachi Traders" and s["invoice"] == "KT-77" and s["receiving"].startswith("R-") and s["story"][0]["kind"] == "carton_labelled"
    assert search.carton_story(w.app, "C-999999-9") is None


# --- the video that belongs to a record ------------------------------------------------------------------------------


def test_opening_a_carton_cuts_the_clip_of_the_table(w):
    with w.worker.tx() as tx:
        tell_new(tx)
    e = w.app.one("select e.*, c.name as camera from wi.evidence e join wi.camera c on c.id = e.camera_id join wi.evidence_link l on l.evidence_id = e.id where l.type = 'carton' and l.id = (select id from wi.carton where code = %s)", (w.a,))
    at = w.app.value("select at from wi.event where kind = 'carton_opened'")
    assert e["camera"] == "Table" and e["state"] == "wanted" and e["from_at"] <= at - 10 * SECOND and e["to_at"] >= at
    story = {x["kind"]: x for x in search.carton_story(w.app, w.a)["story"]}
    assert [p["camera"] for p in story["carton_opened"]["proof"]] == ["Table"]
    # Taking five pieces a second later is on the same clip.
    assert w.app.value("select count(*) from wi.evidence where camera_id = %s", (w.table,)) == 1
    assert w.app.value("select count(*) from wi.evidence where camera_id = %s", (w.door,)) == 1, "loading and counting at the door"


def test_a_camera_that_is_not_watching_is_not_asked(w):
    w.worker.run("update wi.camera_health set status = 'offline'")
    with w.worker.tx() as tx:
        tell_new(tx)
    assert w.app.value("select count(*) from wi.evidence") == 0


def test_a_time_and_a_place_find_the_movement(w):
    at = now() - dt.timedelta(hours=1)
    m = moved(w, "out", at=at)
    e = w.worker.insert("evidence", {"kind": "clip", "state": "ready", "camera_id": w.door, "from_at": at - 3 * SECOND, "to_at": at + 9 * SECOND, "path": "x.mp4", "mime": "video/mp4", "bytes": 1, "source": "live"}, "id")["id"]
    w.worker.insert("movement_view", {"movement_id": m, "camera_id": w.door, "started_at": at, "ended_at": at + 5 * SECOND, "score": 0.9, "track": [[0, 1, 2, 3, 4, 0.9]], "features": b"\0\0", "clip_id": e})
    span = Span(at - dt.timedelta(minutes=5), at + dt.timedelta(minutes=5), "moment")
    [row] = search.timeline(w.app, [("zone", w.zones["gate"])], span, "en", w.site)
    assert row["type"] == "movement" and row["views"][0]["clip"] == "ready" and row["views"][0]["camera"] == "Door"
    assert not search.timeline(w.app, [("zone", w.zones["rack b"])], span, "en", w.site)
    [told] = search.movements_by_id(w.app, [m], "ur", w.site)
    assert told["text"] and told["when"]


def test_what_happened_with_a_supplier(w):
    kinds = {e.get("kind") for e in search.timeline(w.app, [("supplier", w.supplier)], None, "en", w.site)}
    assert {"invoice_confirmed", "delivery_opened"} <= kinds


def test_the_same_clip_is_never_cut_twice(w):
    a = now()
    with w.worker.tx() as tx:
        one = proof.want_clip(tx, w.door, a, a + 20 * SECOND, [("carton", w.app.value("select id from wi.carton limit 1"))])
        two = proof.want_clip(tx, w.door, a + SECOND, a + 19 * SECOND, keep=True)
        other = proof.want_clip(tx, w.table, a, a + 20 * SECOND)
    assert one == two != other and w.app.value("select keep from wi.evidence where id = %s", (one,))
