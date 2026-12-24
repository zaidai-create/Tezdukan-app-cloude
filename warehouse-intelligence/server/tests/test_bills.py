"""Bills: read from PDFs and photos, matched with products and suppliers, never trusted without a person."""

from __future__ import annotations

import dataclasses
import datetime as dt

import cv2
import numpy as np
import pytest

from wi.config import Settings
from wi.core.tell import cases
from wi.demo import bills
from wi.documents import intake, products
from wi.documents.parse import dates, numbers, pack_in_name, pack_size, parse, phones, quantity
from wi.documents.read import NotReadable, Reader, preview


@pytest.fixture(scope="session")
def reader():
    return Reader(threads=2)


def right(bill: bills.Bill, got) -> None:
    assert (got.supplier, got.number, got.date) == (bill.supplier, bill.number, bill.date)
    room = 100 if bill.shape == "d" else 0  # this layout prints no paisa
    assert abs(got.total_paisa - round(bill.total * 100)) <= room
    assert got.adds_up is True
    assert len(got.lines) == len(bill.lines)
    for want, x in zip(bill.lines, got.lines, strict=True):
        assert (x.cartons, x.pack, x.loose) == (want.cartons, want.pack, want.loose), want
        assert abs(x.amount_paisa - round(want.amount * 100)) <= room
        assert want.name in x.description


@pytest.mark.parametrize("shape", "abcde")
def test_a_pdf_from_a_billing_program_is_read_exactly(reader, shape):
    for seed in range(12):
        bill = bills.make(seed, shape)
        right(bill, parse(reader.read(bills.pdf(bill), "application/pdf")))


@pytest.mark.parametrize("shape", "acd")
def test_a_photo_taken_at_an_angle(reader, shape):
    bill = bills.make(3, shape)
    right(bill, parse(reader.read(bills.photo(bill, 3, 0.7), "image/jpeg")))


def test_a_photo_lying_on_its_side(reader):
    bill = bills.make(4, "a")
    picture = cv2.rotate(cv2.imdecode(np.frombuffer(bills.photo(bill, 1, 0.3), np.uint8), 1), cv2.ROTATE_90_CLOCKWISE)
    right(bill, parse(reader.read(cv2.imencode(".jpg", picture)[1].tobytes(), "image/jpeg")))


def test_every_line_knows_its_place_on_the_paper(reader):
    """The screen marks the line on the picture while the owner checks it, also on a leaning photo that lies on its side."""
    bill = bills.make(4, "a")
    pdf = bills.pdf(bill)
    for i, x in enumerate(parse(reader.read(pdf, "application/pdf")).lines):
        printed = 1 - (842 - 60 - 48 - 42 - 18 * (i + 1) + 3) / 842  # see demo/bills.py
        assert x.spot["page"] == 0 and abs(sum(x.spot["at"][1::2]) / 4 - printed) < 0.006

    photo = cv2.rotate(cv2.imdecode(np.frombuffer(bills.photo(bill, 1, 0.6), np.uint8), 1), cv2.ROTATE_90_CLOCKWISE)
    data = cv2.imencode(".jpg", photo)[1].tobytes()
    [sheet] = reader.read(data, "image/jpeg")
    assert sheet.turn == 270
    upright = preview(data, "image/jpeg", 0, sheet.turn, widest=2400)
    h, w = upright.shape[:2]
    lines = parse([sheet]).lines
    for want, x in ((bill.lines[0], lines[0]), (bill.lines[-1], lines[-1])):
        corners = np.float32(x.spot["at"]).reshape(4, 2) * [w, h]
        turn = cv2.getPerspectiveTransform(np.float32(corners), np.float32([[20, 20], [1220, 20], [1220, 60], [20, 60]]))
        strip = reader.picture(cv2.warpPerspective(upright, turn, (1240, 80), borderValue=(255, 255, 255)))
        assert want.name.split()[0].lower() in strip.text.lower(), (want, strip.text)
        assert f"{want.amount:.0f}"[:3] in strip.text.replace(",", ""), (want, strip.text)


def test_numbers_as_printed():
    assert numbers("1,25,000/-")[0] == 125000
    assert numbers("Rs. 1,250.50")[0] == 1250.5
    assert numbers("98,208")[0] == 98208
    assert 98208 in numbers("98.208")
    assert numbers("98.208.00")[0] == 98208
    assert numbers("l2O")[0] == 120
    assert numbers("97,4401-")[0] == 97440, "the slash of /- read as a one"
    assert numbers("Rs 1,25,0001-")[0] == 125000
    assert numbers("6,1441")[0] != 6144, "nothing is cut off without the dash behind it"
    assert numbers("Soap") == []
    assert [quantity(t) for t in ("29 Ctn", "10+2", "5-12", "3 Dz", "7", "x")] == [(29, None, "carton"), (10, 2, None), (5, 12, None), (3, None, "dozen"), (7, None, None), None]
    assert [pack_size(t) for t in ("1x48", "48", "48 Pcs", "6x12", "abc")] == [48, 48, 48, 72, None]
    assert [pack_in_name(t) for t in ("Tea 190g (24 Pcs)", "Soap 100g x 48", "Baby Diapers 40s", "Oil 1x12")] == [24, 48, None, 12]


def test_dates_and_phones():
    want = dt.date(2026, 8, 5)
    for text in ("05/08/2026", "5-8-26", "05.08.2026", "5 Aug 2026", "05-Aug-26", "August 5, 2026", "2026-08-05"):
        assert dates(f"Date: {text}") == [want], text
    assert dates("45/19/2026") == []
    assert phones("Cell 0300-1234567, +92 321 7654321, 021-34567890") == ["+923001234567", "+923217654321"]


@pytest.fixture
def shop(world, tmp_path):
    world.settings = Settings(data=tmp_path)
    for name, brand, pack in (("Rose Beauty Soap 100g", None, 48), ("Rose Beauty Soap 200g", None, 36), ("Black Tea Classic 190g", None, 24), ("Mint Toothpaste 75g", None, 72)):
        world.products[name] = str(world.app.insert("product", {"name": name, "brand": brand, "pieces_per_carton": pack})["id"])
    return world


def take(shop, data, reader, **more):
    doc, new = intake.receive(shop.app, shop.settings, data, "whatsapp", **more)
    return doc, new, intake.read_document(shop.worker, shop.settings, reader, doc["id"]) if new else None


def bill_of(*lines, number="A-101", supplier="Karachi Traders", shape="a", **more):
    return bills.Bill(supplier, number, dt.date(2026, 12, 20), [bills.Line(*x) for x in lines], shape, **more)


SOAP, TEA, PASTE = ("Rose Beauty Soap 100g", 10, 48, 0, 62.0), ("Black Tea Classic 190g", 4, 24, 0, 385.0), ("Mint T/Paste 75 gm", 2, 72, 0, 96.0)


def lines_of(shop, invoice):
    return shop.app.all("select * from wi.invoice_line where invoice_id = %s order by pos", (invoice,))


def test_from_whatsapp_to_a_question_for_the_owner(shop, reader):
    doc, new, invoice = take(shop, bills.pdf(bill_of(SOAP, TEA)), reader, sender_phone="+923001112233")
    assert new
    assert shop.app.value("select state::text from wi.document where id = %s", (doc["id"],)) == "read"
    row = shop.app.one("select * from wi.invoice where id = %s", (invoice["id"],))
    assert (row["state"], row["number"], row["total_paisa"], str(row["supplier_id"])) == ("check", "A-101", 6672000, shop.supplier)
    soap, tea = lines_of(shop, invoice["id"])
    assert (str(soap["product_id"]), soap["product_from"], soap["pieces"]) == (shop.products["Rose Beauty Soap 100g"], "similar", 480)
    assert str(tea["product_id"]) == shop.products["Black Tea Classic 190g"]
    [k] = cases(shop.app, "k.state = 'open'", (), "en", "Asia/Karachi")
    assert (k["kind"], k["text"]) == ("invoice_check", "Bill A-101 from Karachi Traders: everything adds up")
    assert shop.app.value("select count(*) from wi.ledger_tx") == 0, "a bill is not proof that goods arrived"
    # The owner says yes. From now on this supplier's words are known.
    shop.app.call("invoice_confirm", shop.owner, invoice["id"])
    assert cases(shop.app, "k.state = 'open'", (), "en", "Asia/Karachi") == []
    _, _, second = take(shop, bills.pdf(bill_of(SOAP, number="A-102")), reader)
    assert [x["product_from"] for x in lines_of(shop, second["id"])] == ["learned"]


def test_what_cannot_be_matched_is_left_open(shop, reader):
    _, _, invoice = take(shop, bills.pdf(bill_of(PASTE, ("Cooking Oil Pouch 1L", 5, 12, 0, 545.0), ("Rose Beauty Soap 150g", 1, 48, 0, 80.0), supplier="Unknown Star Agency")), reader)
    paste, oil, other_size = lines_of(shop, invoice["id"])
    assert str(paste["product_id"]) == shop.products["Mint Toothpaste 75g"], "T/Paste is Toothpaste"
    assert oil["product_id"] is None
    assert other_size["product_id"] is None, "150 g is neither 100 g nor 200 g"
    [k] = cases(shop.app, "k.state = 'open'", (), "en", "Asia/Karachi")
    assert k["text"] == "Bill A-101 from an unknown supplier: the supplier is not known yet; 2 products are new"


def test_a_bill_that_does_not_add_up_is_reported(shop, reader):
    wrong = bill_of(SOAP, TEA)
    honest = bills.cells

    def changed(bill, i):
        out = honest(bill, i)
        return [*out[:-1], "39,960.00"] if i == 1 else out  # printed instead of 36,960.00

    bills.cells = changed
    try:
        _, _, invoice = take(shop, bills.pdf(wrong), reader)
    finally:
        bills.cells = honest
    line = lines_of(shop, invoice["id"])[1]
    assert (line["amount_paisa"], line["confidence"] < 0.7) == (3996000, True), "what is printed stays, marked as doubtful"
    checks = {c["code"]: c for c in shop.app.value("select checks from wi.invoice where id = %s", (invoice["id"],))}
    assert (checks["line_sum"]["ok"], checks["total_sum"]["ok"]) == (False, False)
    [k] = cases(shop.app, "k.state = 'open'", (), "en", "Asia/Karachi")
    assert "in 1 lines, quantity × rate is not the amount; the lines add up to Rs 69,720, the bill says Rs 66,720" in k["text"]


def test_the_same_bill_twice(shop, reader):
    bill = bill_of(SOAP, TEA)
    _, _, invoice = take(shop, bills.pdf(bill), reader)
    _, new, twin = take(shop, bills.photo(bill, 5, 0.4), reader)
    assert new, "a photo is another file"
    assert shop.app.value("select duplicate_of from wi.invoice where id = %s", (twin["id"],)) == invoice["id"]
    assert "invoice_duplicate" in [k["kind"] for k in cases(shop.app, "k.state = 'open'", (), "en", "Asia/Karachi")]


def test_the_very_same_file_is_kept_once(shop, reader):
    data = bills.photo(bill_of(SOAP), 1, 0.2)
    a, new_a = intake.receive(shop.app, shop.settings, data, "whatsapp")
    b, new_b = intake.receive(shop.app, shop.settings, data, "upload")
    assert (new_a, new_b, a["id"]) == (True, False, b["id"])


def test_other_pictures_and_broken_files(shop, reader):
    noise = cv2.GaussianBlur(np.random.default_rng(0).integers(0, 255, (600, 800, 3), np.uint8), (0, 0), 5)
    doc, _, invoice = take(shop, cv2.imencode(".jpg", noise)[1].tobytes(), reader)
    assert invoice is None
    assert shop.app.value("select state::text from wi.document where id = %s", (doc["id"],)) == "not_invoice"
    doc, _, invoice = take(shop, b"%PDF-1.7 broken", reader)
    assert invoice is None
    assert shop.app.one("select state::text, error from wi.document where id = %s", (doc["id"],)) == {"state": "failed", "error": "This PDF cannot be opened. It may be damaged or have a password."}
    with pytest.raises(NotReadable):
        intake.receive(shop.app, shop.settings, b"MZ\x90 program", "whatsapp", file_name="bill.pdf")


def test_cartons_or_pieces_is_told_by_the_price(shop):
    x = parse([]).lines
    assert x == []
    from wi.documents.parse import Line

    catalogue = products.Catalogue(shop.app)
    soap = shop.products["Rose Beauty Soap 100g"]
    catalogue.products[soap]["cost"] = 6200.0
    by_piece, by_carton, unclear = (Line("", "", quantity=96, rate_paisa=r, rate_per="unknown") for r in (6300, 300000, 50000))
    assert catalogue.settle(by_piece, soap, None)
    assert catalogue.settle(by_carton, soap, None)
    assert (by_piece.cartons, by_piece.loose, by_piece.rate_per) == (2, 0, "piece")
    assert (by_carton.cartons, by_carton.rate_per) == (96, "carton")
    assert not catalogue.settle(unclear, soap, None), "asked, not guessed"


def test_the_sender_and_the_phone_on_the_bill_tell_the_supplier(shop, reader):
    shop.admin.run("update wi.supplier set phone = '+923451234567' where id = %s", (shop.supplier,))
    _, _, invoice = take(shop, bills.pdf(bill_of(SOAP, supplier="Agency Office", phone="0345-1234567")), reader)
    assert str(invoice["supplier_id"]) == shop.supplier


def test_sample_bills_are_made_up_the_same_way_every_time():
    assert dataclasses.asdict(bills.make(5)) == dataclasses.asdict(bills.make(5))
