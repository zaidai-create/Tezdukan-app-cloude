"""Bills through the web server: from the photo on the phone to what is owed."""

from __future__ import annotations

import datetime as dt

import cv2
import numpy as np
import pytest
from web import Phone

from wi.demo import bills
from wi.documents import intake
from wi.documents.read import Reader


@pytest.fixture(scope="module")
def reader():
    return Reader(threads=2)


def bill_of(*lines, number="A-101", supplier="Karachi Traders", shape="a", **more):
    return bills.Bill(supplier, number, dt.date(2026, 12, 20), [bills.Line(*x) for x in lines], shape, **more)


SOAP, TEA = ("Soap", 10, 48, 0, 62.0), ("Black Tea Classic 190g", 4, 24, 0, 385.0)


@pytest.fixture
def send(server, world, reader):
    """Uploads a paper and lets the worker read it."""

    def go(phone, data, name="bill.pdf", expect=200, **form):
        r = phone.raw("POST", "/api/bills", files={"file": (name, data, "application/octet-stream")}, data=form)
        assert r.status_code == expect, r.text
        out = r.json()
        if expect == 200 and out["new"]:
            intake.read_document(world.worker, server.s, reader, out["document"])
        return out

    return go


def bill(phone, sent):
    return phone.get(f"/api/bill/{phone.get(f'/api/document/{sent["document"]}')['bill']}")


def test_from_a_photo_to_a_confirmed_bill(owner, boss, hand, world, send):
    sent = send(boss, bills.photo(bill_of(SOAP, TEA), 3, 0.3), "photo.jpg", source="share")
    assert sent["new"] and sent["state"] == "new"
    page = bill(boss, sent)
    assert (page["number"], page["supplier"], page["total_paisa"], page["state"], page["status"]) == ("A-101", "Karachi Traders", 6672000, "check", "check")
    soap, tea = page["lines"]
    assert (soap["product"], soap["product_from"], soap["cartons"], soap["pack_size"]) == ("Soap", "similar", 10, 48)
    assert tea["product_id"] is None and [x["name"] for x in tea["likely"]] == ["Tea"]
    assert {x["code"]: x["ok"] for x in page["checks"]}["product_unknown"] is False
    assert [x["text"] for x in page["checks"] if not x["ok"]] == ["1 products are new"]
    # The line can be marked on the picture that is shown next to it.
    assert soap["spot"]["page"] == 0 and page["paper"]["pages"] == 1
    r = boss.raw("GET", f"/api/document/{sent['document']}/page/0")
    picture = cv2.imdecode(np.frombuffer(r.content, np.uint8), 1)
    assert r.headers["content-type"] == "image/jpeg" and picture.shape[0] > 800
    assert boss.raw("GET", f"/api/document/{sent['document']}/page/5").status_code == 404
    file = boss.raw("GET", f"/api/document/{sent['document']}/file")
    assert file.headers["content-disposition"].startswith("attachment")
    # One tap on the suggestion, and the bill is clean.
    page = boss.post(f"/api/bill/{page['id']}/product/{tea['id']}?product={world.products['tea']}")
    assert all(x["ok"] for x in page["checks"])
    assert "paid_paisa" not in page
    boss.do("invoice_confirm", 403, invoice=page["id"]) if not world.app.value("select wi.may('supervisor', 'invoice.check')") else boss.do("invoice_confirm", invoice=page["id"])
    page = owner.get(f"/api/bill/{page['id']}")
    assert (page["state"], page["status"], page["paid_paisa"]) == ("confirmed", "waiting_for_goods", 0)
    assert hand.get(f"/api/bill/{page['id']}", 403)
    assert hand.raw("GET", f"/api/document/{sent['document']}/page/0").status_code == 403
    assert {s["name"]: s["pieces"] for s in owner.get("/api/stock")}["Soap"] == 0, "a bill is not proof that goods arrived"
    # The very same file is not a second bill.
    again = send(owner, b"x" * 3 and bills.photo(bill_of(SOAP, TEA), 3, 0.3), "photo2.jpg")
    assert (again["new"], again["bill"]) == (False, page["id"])


def test_correcting_a_bill_by_hand(owner, send):
    page = bill(owner, send(owner, bills.pdf(bill_of(SOAP, TEA))))
    soap, tea = page["lines"]

    def line(x, **new):
        keys = ("id", "description", "product_id", "cartons", "pack_size", "loose_pieces", "rate_paisa", "rate_per", "discount_paisa", "amount_paisa")
        return {**{k: x[k] for k in keys}, **new}

    head = {k: page[k] for k in ("supplier_id", "number", "invoice_date", "due_date", "discount_paisa", "tax_paisa", "other_paisa", "total_paisa")}
    # A wrong quantity: the sum no longer fits, and it says so. Nothing is quietly repaired.
    edited = owner.put(f"/api/bill/{page['id']}", {**head, "lines": [line(soap, cartons=9), line(tea)]})
    bad = {x["code"]: x["text"] for x in edited["checks"] if not x["ok"]}
    assert bad["line_sum"] == "in 1 lines, quantity × rate is not the amount"
    assert edited["lines"][0]["amount_paisa"] == soap["amount_paisa"]
    # New order, one line more, one line gone.
    extra = {"description": "Matches", "cartons": 1, "pack_size": 10, "rate_paisa": 1000, "amount_paisa": 10000}
    edited = owner.put(f"/api/bill/{page['id']}", {**head, "number": " B-7 ", "lines": [extra, line(soap)]})
    assert [x["description"] for x in edited["lines"]] == ["Matches", soap["description"]]
    assert edited["number"] == "B-7" and edited["subtotal_paisa"] == 10000 + soap["amount_paisa"]
    assert {x["code"]: x["text"] for x in edited["checks"] if not x["ok"]}["total_sum"].startswith("the lines add up to Rs 29,860, the bill says Rs 66,720")
    owner.put(f"/api/bill/{page['id']}", {**head, "lines": [{"cartons": -1}]}, 422)
    owner.do("invoice_cancel", invoice=page["id"], reason="wrong supplier")
    assert owner.put(f"/api/bill/{page['id']}", {**head, "lines": []}, 409)["code"] == "WI004"


def test_a_bill_written_by_hand_is_typed_next_to_its_picture(owner, world, send, server):
    """The local reader cannot read handwriting. Then the owner types what is on the picture."""
    paper = np.full((900, 700, 3), 250, np.uint8)
    cv2.line(paper, (40, 60), (600, 80), (90, 60, 40), 3)
    sent = send(owner, cv2.imencode(".jpg", paper)[1].tobytes(), "hand.jpg", source="camera")
    listed = owner.get("/api/bills?show=check")
    assert [p["id"] for p in listed["papers"]] == [sent["document"]] and listed["bills"] == []
    made = owner.do("invoice_by_hand", document=sent["document"], supplier=world.supplier)
    key = made["id"] if isinstance(made, dict) else made
    page = owner.get(f"/api/bill/{key}")
    assert page["paper"]["id"] == sent["document"] and page["lines"] == []
    page = owner.put(f"/api/bill/{key}", {"supplier_id": world.supplier, "number": "77", "invoice_date": "2026-12-20", "total_paisa": 480_00,
                                          "lines": [{"description": "Soap", "product_id": world.products["soap"], "cartons": 1, "pack_size": 48, "rate_paisa": 10_00, "amount_paisa": 480_00}]})
    assert all(x["ok"] for x in page["checks"]), page["checks"]
    owner.do("invoice_confirm", invoice=key)
    assert owner.get("/api/bills?show=waiting")["bills"][0]["number"] == "77"


def test_short_goods_and_what_is_owed(owner, hand, world, send):
    page = bill(owner, send(owner, bills.pdf(bill_of(SOAP))))
    owner.do("invoice_confirm", invoice=page["id"])
    r = hand.do("receiving_open", supplier=world.supplier, invoice=page["id"])
    seen = hand.get(f"/api/in/{r['id']}")
    assert seen["expected"] == [{"product_id": world.products["soap"], "product": "Soap", "pack_size": 48, "label_cartons": True}], "the worker is not told how many to find"
    hand.do("receiving_count", receiving=r["id"], product=world.products["soap"], pack=48, cartons=8)
    hand.do("receiving_done", receiving=r["id"])
    owner.do("receiving_verify", receiving=r["id"])
    page = owner.get(f"/api/bill/{page['id']}")
    assert page["status"] == "difference"
    assert [(x["product"], x["invoiced_pieces"], x["received_pieces"], x["difference"]) for x in page["compare"]] == [("Soap", 480, 384, -96)]
    case = owner.get(f"/api/case/{page['case']['id']}")
    assert case["kind"] == "delivery_difference" and case["compare"]
    [s] = [x for x in owner.get("/api/suppliers") if x["id"] == world.supplier]
    assert (s["billed_paisa"], s["claim_paisa"]) == (2976000, 96 * 6200)
    pay = owner.do("payment_record", supplier=world.supplier, invoice=page["id"], amount=1_000_000, method="easypaisa", reference="TX 9")
    shown = owner.get(f"/api/supplier/{world.supplier}")
    assert shown["account"]["paid_paisa"] == 1_000_000 and shown["payments"][0]["method"] == "easypaisa"
    owner.do("payment_undo", payment=pay["id"] if isinstance(pay, dict) else pay)
    assert owner.get(f"/api/supplier/{world.supplier}")["account"]["paid_paisa"] == 0


def test_files_that_are_no_bill(owner, hand, send):
    assert send(owner, b"MZ\x90\x00 a program", "bill.pdf", 422)["error"]["message"] == "Please send a PDF or a photo (JPG or PNG)."
    assert send(owner, b"", "bill.pdf", 422)
    send(hand, b"%PDF-1.4", "bill.pdf", 403)
    with pytest.raises(AssertionError):
        send(Phone(owner.client, None), b"%PDF-1.4")
