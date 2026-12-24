"""The invented warehouse: built through the real door, so it is also a test of everything working together."""

from __future__ import annotations

import datetime as dt
import shutil
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from wi.api import create_app
from wi.db import Database
from wi.demo.phone import Phone
from wi.demo.pretend import Pretend
from wi.demo.show import _still_today, demo_settings, fill, private_postgres
from wi.demo.world import CAMERAS, afternoon_zone, floor_points, tokens
from wi.vision.geometry import Floor


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    home = tmp_path_factory.mktemp("demo")
    with private_postgres(home / "postgres") as socket:
        s = demo_settings(socket, home, "127.0.0.1", 8091)
        about = fill(socket, s, 3)
        db = Database(s.app_db, max_size=6).open()
        with TestClient(create_app(s), base_url="http://127.0.0.1:8091", raise_server_exceptions=False) as client:
            yield {"s": s, "db": db, "about": about, "phones": {n: Phone(client, t) for n, t in tokens(db).items()}, "client": client}
        db.close()
    if Path(socket).parent == Path("/var/tmp"):
        shutil.rmtree(socket)


def test_the_book_is_whole_and_in_the_order_of_time(demo):
    db = demo["db"]
    assert db.value("select wi.event_chain_broken_at()") is None
    assert db.value("select count(*) from (select at, lag(at) over (order by id) before from wi.event) x where at < before") == 0
    assert db.value("select max(id) - count(*) from wi.event") == 0, "no gap in the numbers"
    assert db.value("select max(at) from wi.event") <= dt.datetime.now(dt.UTC)


def test_every_piece_went_through_the_ledger(demo):
    db = demo["db"]
    assert db.value("select count(*) from (select tx_id from wi.ledger_entry group by tx_id, product_id having sum(pieces) <> 0) x") == 0, "what comes to one place leaves another"
    assert db.value("select count(*) from wi.ledger_tx where authorisation_id is null") == 0
    assert db.value("select count(*) from wi.stock where pieces < 0 or bulk_cartons < 0") == 0


def test_only_a_person_made_labels(demo):
    db = demo["db"]
    assert db.value("select count(*) from wi.label_fact") > 10
    assert db.value("select count(*) from wi.label_fact where person_id is null") == 0


def test_what_waits_for_the_owner_today(demo):
    kamran = demo["phones"]["Kamran"]
    kinds = {x["kind"] for x in kamran.get("/api/todo")["items"]}
    # After three days the model may not decide alone yet: it asks about the two trips before anything is made of them.
    assert "out_without_dispatch" in kinds or "important" in {q["reason"] for q in kamran.get("/api/questions")["questions"]}
    assert {"after_hours", "delivery_difference", "invoice_check", "count_difference", "approve", "verify"} <= kinds
    assert "gate_difference" not in kinds, "the usual share is learned, nothing old is brought up again"


def test_all_pictures_exist(demo):
    s, db = demo["s"], demo["db"]
    rows = db.all("select path from wi.evidence where state = 'ready' union select path from wi.document union select path from wi.frame")
    assert rows
    assert [r["path"] for r in rows if not (s.data / r["path"]).is_file()] == []


OWNER = ["/api/me", "/api/now", "/api/todo", "/api/questions", "/api/cases", "/api/cases?state=closed", "/api/movements", "/api/movements?state=unmatched", "/api/events", "/api/notices", "/api/stock", "/api/cartons", "/api/in", "/api/out", "/api/counts",
         "/api/products", "/api/customers", "/api/places", "/api/map", "/api/bills?show=all", "/api/bills?show=check", "/api/suppliers", "/api/cameras", "/api/blind?days=7", "/api/labels", "/api/people", "/api/rights", "/api/learning", "/api/site", "/api/system", "/api/system/seal",
         "/api/search?q=soap", "/api/search?q=yesterday"]
HAND = ["/api/me", "/api/stock", "/api/cartons", "/api/in", "/api/out", "/api/counts", "/api/products", "/api/places", "/api/map"]


@pytest.mark.parametrize("path", OWNER)
def test_every_screen_of_the_owner_has_its_data(demo, path):
    demo["phones"]["Kamran"].get(path)


@pytest.mark.parametrize("path", HAND)
def test_every_screen_of_a_worker_has_its_data(demo, path):
    demo["phones"]["Bilal"].get(path)


@pytest.mark.parametrize(("table", "path"), [
    ("wi.product", "/api/stock/{}"), ("wi.carton", "/api/carton/{}"), ("wi.receiving", "/api/in/{}"), ("wi.dispatch", "/api/out/{}"), ("wi.invoice", "/api/bill/{}"), ("wi.supplier", "/api/supplier/{}"), ("wi.movement", "/api/movement/{}"),
    ('wi."case"', "/api/case/{}"), ("wi.camera", "/api/camera/{}"), ("wi.person", "/api/person/{}"), ("wi.document", "/api/document/{}")])
def test_every_single_page_opens(demo, table, path):
    for r in demo["db"].all(f"select id from {table} order by random() limit 12"):
        demo["phones"]["Kamran"].get(path.format(r["id"]))


def test_reports_and_replay_of_every_day(demo):
    kamran, today = demo["phones"]["Kamran"], dt.date.fromisoformat(demo["about"]["day"])
    for back in range(4):
        day = (today - dt.timedelta(days=back)).isoformat()
        assert kamran.get(f"/api/reports/day/{day}")["day"] == day
        assert kamran.get(f"/api/replay/{day}")["moves"]
    assert kamran.get(f"/api/reports/money?first={today - dt.timedelta(days=3)}&last={today}")["billed_paisa"] > 0
    assert kamran.get(f"/api/reports/flow?first={today - dt.timedelta(days=3)}&last={today}")


def test_live_pictures_of_the_demo(demo):
    from wi.vision.now import unpack, want

    pretend = Pretend(Database(demo["s"].worker_db, max_size=2).open(), demo["s"])
    pretend.start()
    try:
        folder = demo["s"].quick("live")
        cameras = [str(r["id"]) for r in demo["db"].all("select id from wi.camera")]
        assert len(cameras) == len(CAMERAS)
        want(folder, cameras[0])
        end = time.monotonic() + 8
        while time.monotonic() < end and not ((folder / "floor.json").exists() and all((folder / f"{c}.now").exists() for c in cameras)):
            time.sleep(0.05)
        about, picture = unpack((folder / f"{cameras[0]}.now").read_bytes())
        assert about["size"] == [854, 480]
        assert picture[:2] == b"\xff\xd8"
    finally:
        pretend.stop()
        pretend.db.close()


@pytest.mark.parametrize("hour", range(24))
def test_it_is_always_a_busy_afternoon(hour):
    from zoneinfo import ZoneInfo

    now = dt.datetime(2026, 5, 4, hour, 20, tzinfo=dt.UTC)
    assert now.astimezone(ZoneInfo(afternoon_zone(now))).hour == 15


def test_a_demo_of_yesterday_is_built_again():
    now = dt.datetime(2026, 5, 4, 11, 0, tzinfo=dt.UTC)
    known = {"day": "2026-05-04", "zone": afternoon_zone(now)}
    assert _still_today(known, now)
    assert not _still_today(known, now + dt.timedelta(days=1))
    assert not _still_today({}, now)


def test_the_invented_cameras_know_the_floor():
    for stand, at, _ in CAMERAS.values():
        plan = Floor(floor_points(stand, at))
        u, v, x, y = floor_points(stand, at)[0]
        found = plan.at((u, v))
        assert found is not None
        assert abs(found[0] - x) + abs(found[1] - y) < 0.2
