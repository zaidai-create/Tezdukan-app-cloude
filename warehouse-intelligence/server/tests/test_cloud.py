"""The optional cloud reader, against a stand-in for Anthropic's server on this machine. No request
leaves the computer in this test."""

from __future__ import annotations

import datetime as dt
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from wi.cloud import Cloud
from wi.config import Settings
from wi.demo import bills
from wi.documents import intake
from wi.documents.read import Reader


class Anthropic:
    """Answers like the Messages API. `replies` holds texts, or (status, body)."""

    def __init__(self):
        self.asked, self.replies = [], []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                outer.asked.append({"path": self.path, "beta": self.headers.get("anthropic-beta", ""), **json.loads(self.rfile.read(int(self.headers["Content-Length"])))})
                reply = outer.replies.pop(0)
                status, body = reply if isinstance(reply, tuple) else (200, reply)
                if isinstance(body, str):
                    body = [{"type": "text", "text": body}]
                if isinstance(body, list):
                    stop = "tool_use" if any(b["type"] == "tool_use" for b in body) else "end_turn"
                    body = {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "content": body, "stop_reason": stop, "stop_sequence": None, "usage": {"input_tokens": 3000, "output_tokens": 500}}
                out = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def cloud(world, tmp_path, monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
        monkeypatch.delenv(name, raising=False)
    server = Anthropic()
    world.server = server
    world.settings = Settings(data=tmp_path, anthropic_api_key="sk-ant-test", anthropic_base_url=server.url, cloud_monthly_limit=2)
    world.cloud = Cloud(world.worker, world.settings)
    yield world
    server.server.shutdown()


def reading(**more):
    line = {"printed": "Soap 10 ctn 48 x 62", "product": "Soap", "quantity": 10, "unit": "carton", "pieces_per_carton": 48, "loose_pieces": 0, "free_pieces": 0, "rate": 62, "rate_is_for": "piece", "discount": 0, "amount": 29760, "clear": True}
    out = {"is_bill": True, "supplier": "Karachi Traders", "supplier_phones": [], "number": "77", "date": "2026-12-20", "lines": [line], "subtotal": None, "discount": 0, "tax": 0, "other_charges": 0, "total": 29760}
    return json.dumps(out | more)


def handwritten():
    """A page the reader on the box cannot make sense of."""
    import cv2
    import numpy as np

    page = np.full((900, 700, 3), 245, np.uint8)
    cv2.putText(page, "Bill", (60, 90), cv2.FONT_HERSHEY_SCRIPT_COMPLEX, 2, (60, 40, 30), 2)
    for y in range(180, 700, 90):
        cv2.polylines(page, [np.int32([[60 + 9 * i, y + int(18 * np.sin(i * 1.7) * np.cos(i * 0.6))] for i in range(60)])], False, (70, 50, 30), 2)
    return cv2.imencode(".jpg", page)[1].tobytes()


def test_a_bill_the_box_cannot_read_goes_to_the_cloud_once(cloud):
    cloud.server.replies.append(reading())
    doc, _ = intake.receive(cloud.app, cloud.settings, handwritten(), "whatsapp", caption="Bill")
    invoice = intake.read_document(cloud.worker, cloud.settings, Reader(2), doc["id"], cloud.cloud)
    [asked] = cloud.server.asked
    assert asked["path"].startswith("/v1/messages")
    assert (asked["model"], asked["fallbacks"]) == ("claude-opus-5-6", "default")
    assert asked["output_config"]["format"]["type"] == "json_schema"
    assert [c["type"] for c in asked["messages"][0]["content"]] == ["image", "text"]
    row = cloud.app.one("select i.*, d.reader from wi.invoice i join wi.document d on d.id = i.document_id where i.id = %s", (invoice["id"],))
    assert (row["reader"], row["number"], row["invoice_date"], row["total_paisa"], row["state"]) == ("cloud", "77", dt.date(2026, 12, 20), 2976000, "check")
    assert cloud.app.one("select purpose, model, input_tokens, output_tokens, ok from wi.cloud_use") == {"purpose": "bill", "model": "claude-opus-5-6", "input_tokens": 3000, "output_tokens": 500, "ok": True}


def test_a_bill_that_was_read_well_stays_here(cloud):
    doc, _ = intake.receive(cloud.app, cloud.settings, bills.pdf(bills.make(2, "a")), "whatsapp")
    assert intake.read_document(cloud.worker, cloud.settings, Reader(1), doc["id"], cloud.cloud)
    assert cloud.server.asked == []


def test_wrong_arithmetic_from_the_cloud_is_noticed(cloud):
    cloud.server.replies.append(reading(total=30000))
    got = cloud.cloud.read_bill(handwritten(), "image/jpeg")
    assert (got.adds_up, got.total_paisa) == (False, 3000000)


def test_the_monthly_limit_holds(cloud):
    cloud.server.replies += [reading(), reading()]
    page = handwritten()
    assert cloud.cloud.read_bill(page, "image/jpeg")
    assert cloud.cloud.read_bill(page, "image/jpeg")
    assert cloud.cloud.read_bill(page, "image/jpeg") is None
    assert len(cloud.server.asked) == 2


@pytest.mark.parametrize("reply", [(400, {"type": "error", "error": {"type": "invalid_request_error", "message": "no"}}), '{"is_bill": tr', (200, {"id": "m", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "content": [], "stop_reason": "refusal", "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 0}})])
def test_trouble_in_the_cloud_changes_nothing(cloud, reply):
    cloud.server.replies.append(reply)
    assert cloud.cloud.read_bill(handwritten(), "image/jpeg") is None


def test_without_a_key_nothing_is_sent(cloud):
    assert Cloud(cloud.worker, Settings()).read_bill(handwritten(), "image/jpeg") is None
    assert cloud.server.asked == []


# --- the question somebody meant ------------------------------------------------------------------


def test_only_the_sentence_leaves_the_box(cloud):
    cloud.server.replies.append(json.dumps({"question": "arrived", "names": "Karachi Traders", "time": "yesterday"}))
    got = cloud.cloud.choose_question("Karachi walon ka saman kal utra tha kya", ("arrived", "sent", "stock"))
    assert got == ("arrived", "Karachi Traders", "yesterday")
    [asked] = cloud.server.asked
    assert asked["messages"] == [{"role": "user", "content": "Karachi walon ka saman kal utra tha kya"}]
    everything = json.dumps(asked)
    assert "arrived:" in everything and "money:" not in everything, "only the questions this person may ask"
    assert "Bismillah" not in everything and "Hand" not in everything
    assert cloud.app.value("select purpose from wi.cloud_use") == "question"


@pytest.mark.parametrize("reply", ['{"question": "delete_everything", "names": null, "time": null}', '{"question": "unknown", "names": null, "time": null}', '{"question": "arr', (500, {"type": "error", "error": {"type": "api_error", "message": "no"}})])
def test_an_answer_outside_the_list_is_no_answer(cloud, reply):
    cloud.server.replies += [reply] * 3  # the official client tries again by itself after a server error
    assert cloud.cloud.choose_question("kuch bhi", ("arrived", "sent")) is None


def test_the_question_uses_the_same_monthly_limit(cloud):
    cloud.server.replies += [json.dumps({"question": "sent", "names": None, "time": None})] * 3
    assert [cloud.cloud.choose_question("x", ("sent",)) is not None for _ in range(3)] == [True, True, False]
