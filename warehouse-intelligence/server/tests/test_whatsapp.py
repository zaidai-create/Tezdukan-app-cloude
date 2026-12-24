"""WhatsApp from end to end, against a stand-in for Meta's servers that keeps their rules."""

from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import itertools
import json
from types import SimpleNamespace

import httpx
import numpy as np
import pytest

from wi.config import Settings
from wi.core.notify import notify, tell_new
from wi.demo import bills
from wi.jobs.worker import Worker
from wi.vision.carry import WIDTH
from wi.whatsapp import webhook
from wi.whatsapp.client import WhatsApp

OWNER, STRANGER = "+923001112233", "+923219998877"
PHONE_ID = "1055500001"


class Meta:
    """The part of the Cloud API that is used, with the 24-hour rule."""

    def __init__(self):
        self.sent, self.media, self.uploads, self.reads = [], {}, {}, []
        self.wrote: set[str] = set()  # who may get free words
        self.refuse: list[tuple[int, int]] = []  # (http status, code) for the next calls
        self.n = itertools.count(1)
        self.http = httpx.Client(transport=httpx.MockTransport(self.handle))

    def handle(self, r: httpx.Request) -> httpx.Response:
        assert r.headers["Authorization"] == "Bearer secret-token"
        if self.refuse:
            status, code = self.refuse.pop(0)
            return httpx.Response(status, json={"error": {"code": code, "message": "no"}})
        path = r.url.path
        if r.method == "GET" and "/file/" in path:
            return httpx.Response(200, content=self.media[path.rsplit("/", 1)[1]])
        if r.method == "GET":
            key = path.rsplit("/", 1)[1]
            return httpx.Response(200, json={"id": key, "url": f"https://lookaside.example/file/{key}", "file_size": len(self.media[key])})
        assert f"/{PHONE_ID}/" in path
        if path.endswith("/media"):
            key = f"up{next(self.n)}"
            self.uploads[key] = r.content
            return httpx.Response(200, json={"id": key})
        body = json.loads(r.content)
        if body.get("status") == "read":
            self.reads.append(body["message_id"])
            return httpx.Response(200, json={"success": True})
        if body["type"] != "template" and body["to"] not in self.wrote:
            return httpx.Response(400, json={"error": {"code": 131047, "message": "Re-engagement message"}})
        self.sent.append(body)
        return httpx.Response(200, json={"messages": [{"id": f"wamid.out{next(self.n)}"}]})

    def texts(self) -> list[str]:
        out = []
        for b in self.sent:
            part = b[b["type"]]
            out.append(part["body"]["text"] if b["type"] == "interactive" else part.get("body") or part.get("caption") or "")
        return out


@pytest.fixture
def phone(world, tmp_path):
    """The warehouse connected to WhatsApp. `come` is a message that arrives, `work` lets the worker finish."""
    meta = Meta()
    s = Settings(_env_file=None, data=tmp_path, wa_phone_id=PHONE_ID, wa_token="secret-token", wa_app_secret="app-secret", wa_verify_token="hello-token", public_url="https://box.tail1234.ts.net")
    worker = Worker(world.worker, s, wa=WhatsApp(s, meta.http))
    n = itertools.count(1)

    def come(body=None, kind="text", sender=OWNER, key=None, **part):
        key = key or f"wamid.in{next(n)}"
        meta.wrote.add(sender.lstrip("+"))
        inside = {"body": body} if kind == "text" else part
        message = {"from": sender.lstrip("+"), "id": key, "timestamp": "1766563200", "type": kind, kind: inside}
        payload = {"object": "whatsapp_business_account", "entry": [{"id": "1", "changes": [{"field": "messages", "value": {"messaging_product": "whatsapp", "metadata": {"phone_number_id": PHONE_ID}, "contacts": [{"wa_id": sender.lstrip("+"), "profile": {"name": "Somebody"}}], "messages": [message]}}]}]}
        return webhook.take(world.app, s, payload)

    def tap(button, sender=OWNER):
        return come(kind="interactive", sender=sender, type="button_reply", button_reply={"id": button, "title": "Yes"})

    def status(state, key):
        return webhook.take(world.app, s, {"entry": [{"changes": [{"field": "messages", "value": {"metadata": {"phone_number_id": PHONE_ID}, "statuses": [{"id": key, "status": state, "timestamp": "1766563300"}]}}]}]})

    return SimpleNamespace(w=world, s=s, meta=meta, worker=worker, come=come, tap=tap, status=status, work=worker.drain)


def movement(w, s, direction="out", ago=1, score=0.6):
    """A movement at the gate with its picture, as the camera process stores it."""
    at = dt.datetime.now(dt.UTC) - dt.timedelta(minutes=ago)
    with w.worker.tx() as tx:
        camera = tx.value("select id from wi.camera limit 1") or w.app.insert("camera", {"name": "Door", "main_url": "x", "sub_url": "y", "is_gate": True})["id"]
        path = s.folder("evidence") / f"{direction}{ago}.jpg"
        path.write_bytes(b"\xff\xd8 picture")
        e = tx.insert("evidence", {"kind": "snapshot", "state": "ready", "camera_id": camera, "from_at": at, "to_at": at, "path": str(path.relative_to(s.data)), "mime": "image/jpeg", "bytes": 10, "source": "live"})["id"]
        m = tx.insert("movement", {"started_at": at, "ended_at": at + dt.timedelta(seconds=5), "direction": direction, "from_zone_id": w.zones["rack a"], "to_zone_id": w.zones["gate"], "score": score, "verdict": "pending"})["id"]
        tx.insert("movement_view", {"movement_id": m, "camera_id": camera, "started_at": at, "ended_at": at + dt.timedelta(seconds=5), "score": score, "track": [], "features": np.ones(WIDTH, np.float16).tobytes(), "snapshot_id": e})
    return str(m)


# --- the door ----------------------------------------------------------------------------------------


def test_only_meta_gets_in(phone):
    s, body = phone.s, b'{"entry": []}'
    good = "sha256=" + hmac.new(b"app-secret", body, hashlib.sha256).hexdigest()
    assert webhook.genuine(s, body, good)
    assert not webhook.genuine(s, body + b" ", good) and not webhook.genuine(s, body, None) and not webhook.genuine(s, body, good[7:])
    assert not webhook.genuine(Settings(_env_file=None), body, "sha256=" + hmac.new(b"", body, hashlib.sha256).hexdigest()), "without a secret nobody gets in"
    assert webhook.hello(s, "subscribe", "hello-token", "4711") == "4711"
    assert webhook.hello(s, "subscribe", "guess", "4711") is None and webhook.hello(Settings(_env_file=None), "subscribe", "", "4711") is None


@pytest.mark.parametrize("junk", [None, [], "x", {"entry": "no"}, {"entry": [1]}, {"entry": [{"changes": [{"field": "messages", "value": {"messages": ["x"]}}]}]}, {"entry": [{"changes": [{"field": "messages", "value": {"metadata": {"phone_number_id": PHONE_ID}, "messages": [{"id": "a"}], "statuses": ["x", {}]}}]}]}])
def test_strange_input_does_no_harm(phone, junk):
    webhook.take(phone.w.app, phone.s, junk)
    phone.work()
    assert not phone.meta.sent


def test_a_message_that_comes_twice_is_answered_once(phone):
    assert phone.come("how much soap", key="wamid.same") == 1
    assert phone.come("how much soap", key="wamid.same") == 0
    phone.work()
    assert len(phone.meta.sent) == 1 and phone.meta.reads == ["wamid.same"]


# --- questions in words ------------------------------------------------------------------------------


def test_the_owner_asks_and_gets_the_numbers(phone):
    w = phone.w
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 10, 5)
    phone.come("how much soap is there")
    phone.work()
    [text] = phone.meta.texts()
    assert text.startswith("*Soap: 485 pieces in stock*") and "• 10 cartons closed, without label" in text
    assert text.endswith(f"https://box.tail1234.ts.net/stock/{w.products['soap']}")


def test_a_stranger_learns_nothing(phone):
    phone.come("how much soap is there", sender=STRANGER)
    phone.work()
    assert not phone.meta.sent and not phone.meta.reads
    assert phone.w.app.value("select body from wi.wa_message where phone = %s", (STRANGER,)) == "how much soap is there"


def test_a_voice_message_gets_a_friendly_hint(phone):
    phone.come(kind="audio", id="9", mime_type="audio/ogg")
    phone.work()
    assert phone.meta.texts() == ["Please write your question, or send a bill as a picture or PDF."]


# --- bills ---------------------------------------------------------------------------------------------


def test_a_bill_from_a_supplier_is_read_and_filed(phone):
    bill = bills.make(3)
    phone.meta.media["m1"] = bills.pdf(bill)
    phone.come(kind="document", sender=STRANGER, id="m1", mime_type="application/pdf", filename="invoice.pdf")
    phone.work()
    d = phone.w.app.one("select * from wi.document")
    i = phone.w.app.one("select * from wi.invoice")
    assert d["source"] == "whatsapp" and d["sender_phone"] == STRANGER and d["file_name"] == "invoice.pdf" and d["state"] == "read"
    assert i["number"] == bill.number and i["state"] == "check"
    assert not phone.meta.sent, "suppliers get no message from the warehouse"
    assert phone.w.app.value("select count(*) from wi.ledger_entry") == 0, "a bill never changes the stock"


def test_a_bill_the_owner_forwards_is_summed_up(phone):
    phone.meta.media["m1"] = bills.pdf(bills.make(3))
    phone.come(kind="document", id="m1", mime_type="application/pdf", filename="invoice.pdf")
    phone.work()
    [text] = phone.meta.texts()
    assert text.startswith("I read bill ") and "/bills/" in text and "which product is this?" in text
    phone.come(kind="document", id="m1", mime_type="application/pdf", filename="invoice.pdf")
    phone.work()
    assert "already here" in phone.meta.texts()[-1] and phone.w.app.value("select count(*) from wi.document") == 1


def test_other_files_are_explained(phone):
    phone.meta.media["z"] = b"PK\x03\x04 a zip file"
    phone.come(kind="document", id="z", mime_type="application/zip", filename="x.zip")
    phone.work()
    assert "I can only read pictures" in phone.meta.texts()[0]


# --- YES and NO ------------------------------------------------------------------------------------------


def test_yes_by_whatsapp_counts_and_the_next_one_follows(phone):
    w = phone.w
    first, second = movement(w, phone.s, ago=2), movement(w, phone.s, "in", ago=1)
    with w.worker.tx() as tx:
        tx.run("insert into wi.question (kind, subject_id, reason, priority) values ('is_movement', %s, 'important', 6), ('is_movement', %s, 'unsure', 1)", (first, second))
    phone.come("next question")
    phone.work()
    asked = phone.meta.sent[0]["interactive"]
    assert "Is somebody really carrying goods here?" in asked["body"]["text"] and "1 more waiting" in asked["body"]["text"] and "out of the warehouse" in asked["body"]["text"]
    assert asked["header"]["type"] == "image" and phone.meta.uploads
    buttons = {b["reply"]["title"]: b["reply"]["id"] for b in asked["action"]["buttons"]}
    phone.tap(buttons["Yes"])
    assert w.app.one("select verdict::text, answered_by::text from wi.movement where id = %s", (first,)) == {"verdict": "yes", "answered_by": w.people["owner"]}
    assert w.app.value("select answered_via from wi.question where subject_id = %s", (first,)) == "whatsapp"
    phone.work()
    follow = phone.meta.sent[1]["interactive"]
    assert follow["body"]["text"].startswith("Saved: Yes")
    assert follow["action"]["buttons"][0]["reply"]["id"] != buttons["Yes"]
    phone.tap(buttons["No"])  # the old button again, and another answer
    phone.work()
    assert "already answered" in phone.meta.texts()[-1]
    assert w.app.value("select verdict::text from wi.movement where id = %s", (first,)) == "yes"
    phone.tap(follow["action"]["buttons"][1]["reply"]["id"])
    phone.work()
    assert phone.meta.texts()[-1] == "Saved: No\nNo more questions for now. Thank you!"


def test_nobody_else_can_answer(phone):
    w = phone.w
    m = movement(w, phone.s)
    q = w.worker.one("insert into wi.question (kind, subject_id, reason, priority) values ('is_movement', %s, 'important', 6) returning id", (m,))["id"]
    phone.tap(f"q:{q}:yes", sender=STRANGER)
    phone.tap("q:not-an-id:yes")
    phone.tap("something else")
    phone.work()
    assert w.app.value("select answer from wi.question") is None and not phone.meta.sent


# --- when it may write ---------------------------------------------------------------------------------------


def alert(phone, note="Look please"):
    d = phone.w.app.call("dispatch_create", phone.w.owner, phone.w.customer, [{"product": phone.w.products["soap"], "pack": 48, "cartons": 1}])
    with phone.w.worker.tx() as tx:
        return notify(tx, "owner_asked", {"id": str(d["id"]), "code": d["code"], "who": phone.w.people["hand"], "note": note}, f"/out/{d['id']}", "dispatch.authorise", "urgent")


def test_alerts_wait_until_the_owner_has_written(phone):
    alert(phone)
    phone.work()
    assert not phone.meta.sent and phone.w.app.value("select state::text from wi.wa_message where outgoing") == "held"
    phone.come("hi")
    phone.work()
    texts = phone.meta.texts()
    assert any("Look please" in t for t in texts) and any("Ask me about your warehouse" in t for t in texts)
    alert(phone, "Second")
    phone.work()
    assert "Second" in phone.meta.texts()[-1], "inside the 24 hours it goes out at once"


def test_an_alert_that_was_seen_in_the_app_is_not_repeated(phone):
    alert(phone)
    phone.work()
    phone.w.app.run("update wi.notification set read_at = now()")
    phone.come("hi")
    phone.work()
    assert not any("Look please" in t for t in phone.meta.texts())


def test_a_template_reaches_the_owner_at_any_time(phone):
    phone.s.wa_template = "warehouse_alert"
    alert(phone)
    phone.work()
    [m] = phone.meta.sent
    assert m["type"] == "template" and "Look please" in m["template"]["components"][0]["parameters"][0]["text"]


def test_the_free_month_is_never_exceeded(phone):
    phone.s.wa_monthly_free = 10
    phone.come("hi")
    phone.work()
    for i in range(12):
        alert(phone, f"n{i}")
    phone.work()
    assert sum("n" in t and "Hand" in t for t in phone.meta.texts()) <= 8, "alerts leave room for answers"
    for _ in range(6):
        phone.come("thanks")
        phone.work()
    assert len(phone.meta.sent) == 10
    assert phone.w.app.value("select count(*) from wi.wa_message where state = 'failed' and error like 'The free messages%%'") > 0


def test_trouble_at_meta_is_tried_again(phone):
    phone.come("thanks")
    phone.worker.run_one(("wa_in",))
    phone.meta.refuse = [(500, 131000)]
    phone.work()
    assert not phone.meta.sent
    job = phone.w.app.one("select state::text, attempts, run_at > now() as later from wi.job where kind = 'wa_send'")
    assert job == {"state": "waiting", "attempts": 1, "later": True}
    phone.work(dt.datetime.now(dt.UTC) + dt.timedelta(minutes=2))
    assert phone.meta.texts() == ["You are welcome"]


def test_ticks_never_go_backwards(phone):
    phone.come("thanks")
    phone.work()
    key = phone.w.app.value("select wa_id from wi.wa_message where outgoing")
    state = lambda: phone.w.app.value("select state::text from wi.wa_message where outgoing")  # noqa: E731
    phone.status("read", key)
    phone.status("delivered", key)
    assert state() == "read"


def test_without_a_connection_nothing_is_queued_for_ever(world, tmp_path):
    s = Settings(_env_file=None, data=tmp_path)
    worker = Worker(world.worker, s)
    with world.worker.tx() as tx:
        tell_new(tx)
    world.app.call("stock_opening", world.owner, world.products["soap"], 48, 5, 0)
    d = world.app.call("dispatch_create", world.owner, world.customer, [{"product": world.products["soap"], "pack": 48, "cartons": 1}])["id"]
    world.app.call("dispatch_authorise", world.owner, d)
    world.app.call("dispatch_ask_owner", world.hand, d, "Please")
    with world.worker.tx() as tx:
        assert tell_new(tx)
    worker.drain()
    assert world.app.value("select count(*) from wi.wa_message") == 0
    assert world.app.value("select count(*) from wi.job where state in ('waiting', 'failed')") == 0
    assert world.app.value("select count(*) from wi.notification where kind = 'owner_asked'") == 1
