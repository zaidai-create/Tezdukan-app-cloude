"""The background worker: nothing is lost, nothing is done twice, and each day has its rounds."""

from __future__ import annotations

import datetime as dt
import threading
import time
from types import SimpleNamespace

import pytest
from pydantic import SecretStr

from wi.config import Settings
from wi.core.notify import inbox, tell_new
from wi.demo import bills
from wi.documents import intake
from wi.jobs.worker import DO, LANES, Worker

UTC = dt.UTC
WEDNESDAY = dt.datetime(2026, 12, 23, 0, 0, tzinfo=dt.timezone(dt.timedelta(hours=5)))  # midnight in Karachi


def clock(hour, minute=0, day=0):
    return (WEDNESDAY + dt.timedelta(days=day, hours=hour, minutes=minute)).astimezone(UTC)


@pytest.fixture
def w(world, tmp_path):
    world.app.run("update wi.site set work_start = '09:00', work_end = '19:00', work_days = '{1,2,3,4,5,6}'")
    world.s = Settings(_env_file=None, data=tmp_path)
    world.nights = []
    world.job = Worker(world.worker, world.s, night=lambda: world.nights.append(1))
    return world


def job(w, kind, **payload):
    return w.worker.call("job_add", kind, payload, None)


def test_every_job_that_is_ever_written_down_has_somebody_who_does_it(w):
    assert set(DO) == {k for lane in LANES.values() for k in lane}
    import re
    from pathlib import Path

    root = Path(__file__).parents[1] / "wi"
    used = set()
    for f in [*root.rglob("*.py"), *root.rglob("*.sql")]:
        text = f.read_text(encoding="utf-8")
        used |= set(re.findall(r"""job_add\(\s*'(\w+)'""", text)) | set(re.findall(r'"job_add",\s*"(\w+)"', text))
    assert used and used <= set(DO), used - set(DO)


def test_a_job_that_fails_is_tried_again_later_and_at_last_given_up(w, monkeypatch):
    tried = []

    def broken(worker, payload, now):
        tried.append(now)
        raise ValueError("no luck")

    monkeypatch.setitem(DO, "learn_check", broken)
    job(w, "learn_check")
    now = dt.datetime.now(UTC)
    for wait in (0, 11, 61, 301, 1801, 4000):
        now += dt.timedelta(seconds=wait)
        w.job.drain(now)
    assert len(tried) == 5
    row = w.app.one("select state::text, attempts, error from wi.job where kind = 'learn_check'")
    assert row == {"state": "failed", "attempts": 5, "error": "ValueError: no luck"}


def test_one_broken_job_does_not_stop_the_others(w, monkeypatch):
    done = []
    monkeypatch.setitem(DO, "match_window", lambda *a: 1 / 0)
    monkeypatch.setitem(DO, "gate_check", lambda worker, p, now: done.append(p["dispatch"]))
    job(w, "match_window", dispatch="a")
    job(w, "gate_check", dispatch="b")
    w.job.drain()
    assert done == ["b"]


def test_work_that_was_cut_off_by_a_power_failure_is_done_again(w, monkeypatch):
    done = []
    monkeypatch.setitem(DO, "learn_check", lambda *a: done.append(1))
    job(w, "learn_check")
    w.worker.run("update wi.job set state = 'running', attempts = 1, locked_at = now() - interval '1 minute'")
    fresh = Worker(w.worker, w.s, night=lambda: None)
    threads = fresh.start()
    try:
        for _ in range(60):
            if done:
                break
            time.sleep(0.1)
    finally:
        fresh.stop()
        for t in threads:
            t.join(6)
    assert done == [1]


def test_two_lanes_never_take_the_same_job(w, monkeypatch):
    done = []
    monkeypatch.setitem(DO, "push", lambda worker, p, now: (time.sleep(0.002), done.append(p["notification"])))
    for i in range(40):
        job(w, "push", notification=i)
    lanes = [threading.Thread(target=lambda: [None for _ in iter(lambda: w.job.run_one(("push",)), None)]) for _ in range(4)]
    for t in lanes:
        t.start()
    for t in lanes:
        t.join()
    assert sorted(done) == list(range(40))


def test_a_new_job_is_started_at_once(w, monkeypatch):
    came = threading.Event()
    monkeypatch.setitem(DO, "push", lambda *a: came.set())
    threads = w.job.start()
    try:
        time.sleep(2.5)  # all lanes are asleep now
        began = time.monotonic()
        job(w, "push", notification="x")
        assert came.wait(3)
        assert time.monotonic() - began < 0.7
    finally:
        w.job.stop()
        for t in threads:
            t.join(6)


# --- the day --------------------------------------------------------------------------------------------


def rounds(w, *times):
    out = []
    for t in times:
        out += [x for x in w.job.round(t) if x in ("morning", "reminder", "summary", "night")]
    return out


def test_a_day_has_one_morning_one_evening_and_one_night(w):
    every = [clock(h, m) for h in range(24) for m in (0, 20, 40)]
    assert rounds(w, *every) == ["night", "morning", "reminder", "summary", "night"]
    # The night before and the night after are two nights. A restart in the middle repeats nothing.
    assert len(w.nights) == 2
    again = Worker(w.worker, w.s, night=lambda: w.nights.append(1))
    assert [x for x in again.round(clock(23, 50)) if x in ("morning", "summary", "night")] == []


def test_a_late_start_catches_up(w):
    """The computer was off in the morning: the morning's work is done when it comes back."""
    assert rounds(w, clock(14)) == ["morning"]


def test_a_day_off_is_quiet(w):
    sunday = 4
    assert "morning" not in rounds(w, clock(10, day=sunday), clock(20, day=sunday))
    assert w.app.value("select count(*) from wi.notification where kind = 'summary'") == 0


def test_a_warehouse_that_never_closes_still_has_its_rounds(w):
    w.app.run("update wi.site set work_start = '00:00', work_end = '00:00', work_days = '{1,2,3,4,5,6,7}'")
    assert rounds(w, *(clock(h) for h in range(24))) == ["morning", "reminder", "summary"]


def test_a_round_that_fails_is_still_due(w, monkeypatch):
    from wi.core import notify

    works = notify.daily_summary
    monkeypatch.setattr(notify, "daily_summary", lambda *a: 1 / 0)
    assert "summary" not in rounds(w, clock(20))
    monkeypatch.setattr(notify, "daily_summary", works)
    assert "summary" in rounds(w, clock(20, 1))


def test_the_summary_can_be_read_in_both_languages(w):
    w.make_it_afternoon()
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 10, 5)
    rounds(w, dt.datetime.now(UTC) + dt.timedelta(hours=7))  # ten in the evening of the same day
    for lang, word in (("en", "Record seal"), ("ur", "485")):
        [n] = [n for n in inbox(w.app, w.people["owner"], lang) if n["kind"] == "summary"]
        assert word in n["text"] and n["link"].startswith("/reports/20"), n


# --- who is told what ------------------------------------------------------------------------------------


def test_the_right_people_are_told_and_only_once(w):
    with w.worker.tx() as tx:
        assert tell_new(tx) == 0, "the first start tells no old news"
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 5, 0)
    d = w.app.call("dispatch_create", w.supervisor, w.customer, [{"product": w.products["soap"], "pack": 48, "cartons": 1}])
    with w.worker.tx() as tx:
        assert tell_new(tx) >= 2
        assert tell_new(tx) == 0
    [n] = inbox(w.app, w.people["owner"], "en")
    assert d["code"] in n["title"] + n["text"] and n["link"] == f"/out/{d['id']}"
    assert not inbox(w.app, w.people["hand"], "en") and not inbox(w.app, w.people["supervisor"], "en")


def test_a_phone_rings_and_an_old_phone_is_forgotten(w):
    w.s.push_private_key = SecretStr("key")
    calls = []

    from pywebpush import WebPushException

    def ring(subscription_info, data, **more):
        calls.append((subscription_info["endpoint"], data))
        if "old" in subscription_info["endpoint"]:
            raise WebPushException("gone", response=SimpleNamespace(status_code=410))

    for name in ("new", "old"):
        w.app.insert("push_subscription", {"endpoint": f"https://push.example/{name}", "person_id": w.people["owner"], "keys": {"p256dh": "a", "auth": "b"}}, "endpoint")
    worker = Worker(w.worker, w.s, ring=ring)
    with w.worker.tx() as tx:
        tell_new(tx)
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 5, 0)
    w.app.call("dispatch_create", w.supervisor, w.customer, [{"product": w.products["soap"], "pack": 48, "cartons": 1}])
    with w.worker.tx() as tx:
        tell_new(tx)
    worker.drain()
    assert len(calls) == 2 and all("waiting for your approval" in c[1] and "/out/" in c[1] for c in calls)
    assert [r["endpoint"] for r in w.worker.all("select endpoint from wi.push_subscription")] == ["https://push.example/new"]


def test_a_bill_is_read_in_the_background(w):
    bill = bills.make(5)
    d, new = intake.receive(w.app, w.s, bills.pdf(bill), "upload", person=w.people["owner"])
    assert new
    assert "read_document" in w.job.drain()
    i = w.app.one("select number, state::text as state from wi.invoice where document_id = %s", (d["id"],))
    assert i == {"number": bill.number, "state": "check"}
