"""A working day through the web server: catalogue, deliveries, dispatches, cartons and counts."""

from __future__ import annotations

import re

import cv2
import numpy as np
import pypdfium2
import pytest


def texts(phone, thing):
    return [e["text"] for e in phone.get(f"/api/events?thing={thing}")]


def test_the_catalogue_and_who_changed_it(owner, hand, world):
    p = owner.post("/api/product", {"name": " Dish Wash 500ml ", "brand": "Lemon", "pieces_per_carton": 24, "low_stock_pieces": 48})
    assert (p["name"], p["brand"], p["label_cartons"], p["active"]) == ("Dish Wash 500ml", "Lemon", True, True)
    assert "search" not in p
    changed = owner.put(f"/api/product/{p['id']}", {"name": "Dish Wash 500ml", "brand": "Lemon", "pieces_per_carton": 20, "low_stock_pieces": 48, "home_zone_id": world.zones["rack a"], "label_cartons": False})
    assert changed["pieces_per_carton"] == 20
    assert texts(owner, f"product:{p['id']}")[0] == "Owner changed the product “Dish Wash 500ml”: pieces in a carton: 24 → 20; label every carton: Yes → No; usual place: nothing → rack a"
    # Saving without a change writes nothing into the book.
    before = len(owner.get(f"/api/events?thing=product:{p['id']}"))
    owner.put(f"/api/product/{p['id']}", {"name": "Dish Wash 500ml", "brand": "Lemon", "pieces_per_carton": 20, "low_stock_pieces": 48, "home_zone_id": world.zones["rack a"], "label_cartons": False})
    assert len(owner.get(f"/api/events?thing=product:{p['id']}")) == before
    assert owner.post("/api/product", {"name": "dish wash 500ml", "brand": "Lemon"}, 409)["message"] == "This name is already used."
    assert hand.post("/api/product", {"name": "Nothing"}, 403)["code"] == "WI002"
    assert owner.post("/api/product", {"name": "  "}, 422)["detail"]["fields"] == ["name"]

    owner.post(f"/api/product/{p['id']}/barcode", {"code": "8964000123456", "pieces": 1})
    owner.post(f"/api/product/{p['id']}/barcode", {"code": "8964000123463", "pieces": 24})
    assert hand.get("/api/code?text=8964000123463") == {"type": "product", "code": "8964000123463", "pieces": 24, "id": p["id"], "name": "Dish Wash 500ml", "brand": "Lemon", "pieces_per_carton": 20, "label_cartons": False}
    [row] = hand.get("/api/products?q=dish")
    assert sorted(row["barcodes"]) == [["8964000123456", 1], ["8964000123463", 24]]
    owner.delete(f"/api/product/{p['id']}/barcode/8964000123456")
    assert owner.delete(f"/api/product/{p['id']}/barcode/8964000123456", 404)
    assert hand.get("/api/code?text=8964000123456")["type"] == "unknown"

    s = owner.post("/api/supplier", {"name": "Lahore Distributors", "phone": "0300 1234567", "tax_no": ""})
    assert (s["phone"], s["tax_no"]) == ("+923001234567", None)
    assert owner.post("/api/supplier", {"name": "Another", "phone": "12"}, 422)["detail"]["fields"] == ["phone"]
    assert owner.post("/api/customer", {"name": "Rehmat Store"})["name"] == "Rehmat Store"
    assert [u["name"] for u in owner.get("/api/customers")] == ["Bismillah Store", "Rehmat Store"]


def test_places_signs_and_the_plan(owner, hand, world):
    z = owner.post("/api/place", {"name": "Rack C", "kind": "storage", "floor": [[0, 0], [4, 0], [4, 2], [0, 2]]})
    assert z["place_tag"] == 200
    again = owner.put(f"/api/place/{z['id']}", {"name": "Rack C", "kind": "storage", "floor": [[0, 0], [5, 0], [5, 2], [0, 2]]})
    assert (again["place_tag"], again["floor"][1]) == (200, [5, 0]), "the printed sign stays valid"
    assert texts(owner, f"zone:{z['id']}")[0] == "Owner changed the place “Rack C”: shape on the plan: set anew"
    assert hand.get("/api/code?text=P-200") == {"type": "zone", "id": z["id"], "name": "Rack C", "kind": "storage"}
    plan = hand.get("/api/map")
    assert {x["name"] for x in plan["zones"]} >= {"Rack C", "gate"} and plan["cameras"] == []
    pdf = owner.raw("GET", f"/api/print/signs?place={z['id']}")
    assert pdf.headers["content-type"] == "application/pdf" and len(pypdfium2.PdfDocument(pdf.content)) == 1
    owner.post("/api/place", {"name": "Rack D", "floor": [[0, 0], [4, 0]]}, 422)


@pytest.fixture
def goods(owner, world):
    owner.do("stock_opening", product=world.products["soap"], pack=48, cartons=20, loose=10)
    return owner.do("labels_print", count=6)


def test_labels_are_printed_scanned_and_put_on_cartons(owner, hand, world, goods):
    [batch] = owner.get("/api/labels")
    assert (batch["count"], batch["used"], batch["who"]) == (6, 0, "Owner")
    pdf = owner.raw("GET", f"/api/print/labels/{batch['batch']}?sheet=a4_8")
    assert pdf.status_code == 200
    page = pypdfium2.PdfDocument(pdf.content)[0].render(scale=2.4).to_numpy()
    photo = cv2.imencode(".jpg", page[: page.shape[0] // 4 + 20, : page.shape[1] // 2])[1].tobytes()  # the first label of the sheet
    [seen] = [hand.raw("POST", "/api/scan", files={"file": ("a.jpg", photo, "image/jpeg")}).json()]
    assert seen == {"type": "label", "code": goods["first"], "void": False}
    done = hand.do("carton_label", code=seen["code"], product=world.products["soap"], pack=48, zone=world.zones["rack a"])
    assert done["code"] == goods["first"]
    seen = hand.raw("POST", "/api/scan", files={"file": ("a.jpg", photo, "image/jpeg")}).json()
    assert (seen["type"], seen["product"], seen["pieces"], seen["place"]) == ("carton", "Soap", 48, "rack a")
    one = owner.raw("GET", f"/api/print/labels/{goods['first']}?sheet=roll_100x75")
    assert len(pypdfium2.PdfDocument(one.content)) == 1
    assert owner.raw("GET", "/api/print/labels/nothing").status_code == 404
    blank = cv2.imencode(".png", np.full((200, 200, 3), 255, np.uint8))[1].tobytes()
    r = hand.raw("POST", "/api/scan", files={"file": ("a.png", blank, "image/png")})
    assert (r.status_code, r.json()["error"]["message"]) == (404, "Nothing was recognised. Hold the label straight and closer.")
    r = hand.raw("POST", "/api/scan?looking=true", files={"file": ("a.png", blank, "image/png")})
    assert (r.status_code, r.json()) == (200, {"type": "nothing"})
    assert hand.raw("POST", "/api/scan?looking=true", files={"file": ("a.jpg", photo, "image/jpeg")}).json()["type"] == "carton"
    assert hand.raw("POST", "/api/scan", files={"file": ("a.png", b"no picture", "image/png")}).status_code == 422


def test_the_pattern_on_the_screen_is_the_printed_one(owner, server):
    """The app shows the square pattern of a carton. A camera pointed at the screen must read the same number."""
    from web import Phone

    from wi.vision.tags import TagReader

    read = TagReader()
    for family, number in (("carton", 0), ("carton", 1187), ("badge", 3), ("badge", 212)):
        r = owner.raw("GET", f"/api/tag/{family}/{number}")
        assert (r.status_code, r.headers["content-type"]) == (200, "image/svg+xml")
        side = int(re.search(r'viewBox="-1 -1 (\d+)', r.text)[1])
        picture = np.full((side, side), 255, np.uint8)
        for x, y in re.findall(r"M(-?\d+) (-?\d+)h1v1h-1z", r.text):
            picture[int(y) + 1, int(x) + 1] = 0
        [seen] = read(np.pad(np.kron(picture, np.ones((12, 12), np.uint8)), 40, constant_values=255))
        assert seen.number == number
    assert owner.raw("GET", "/api/tag/carton/2115").status_code == 404
    assert Phone(server, None).raw("GET", "/api/tag/carton/1").status_code == 401


def test_a_photo_of_the_square_code_alone_is_enough(owner, hand, world, goods):
    """The printed bars may be torn. The square pattern still tells which carton this is."""
    pdf = owner.raw("GET", f"/api/print/labels/{goods['first']}?sheet=roll_100x100")
    page = pypdfium2.PdfDocument(pdf.content)[0].render(scale=4).to_numpy()[:, :, :3].copy()
    import zxingcpp

    for b in zxingcpp.read_barcodes(page):
        corners = np.array([[getattr(b.position, k).x, getattr(b.position, k).y] for k in ("top_left", "top_right", "bottom_right", "bottom_left")], np.int32)
        cv2.fillPoly(page, [cv2.convexHull(corners)], (255, 255, 255))
        x0, y0 = corners.min(0) - 12
        x1, y1 = corners.max(0) + 12
        page[max(y0, 0) : y1, max(x0, 0) : x1] = 255
    assert not zxingcpp.read_barcodes(page)
    photo = cv2.imencode(".jpg", page)[1].tobytes()
    assert hand.raw("POST", "/api/scan", files={"file": ("a.jpg", photo, "image/jpeg")}).json()["code"] == goods["first"]


def test_a_delivery_from_the_truck_to_the_shelf(owner, hand, world):
    tea = world.products["tea"]
    r = hand.do("receiving_open", supplier=world.supplier, vehicle="LEA-1234")
    hand.do("receiving_count", receiving=r["id"], product=tea, pack=24, cartons=12, damaged=3)
    page = hand.get(f"/api/in/{r['id']}")
    assert (page["state"], page["supplier"], page["opened_by_name"]) == ("open", "Karachi Traders", "Hand")
    assert [(x["product"], x["cartons"], x["damaged_pieces"]) for x in page["lines"]] == [("Tea", 12, 3)]
    assert "compare" not in page and "gate" not in page
    assert {s["name"]: s["pieces"] for s in owner.get("/api/stock")}["Tea"] == 0, "counted is not yet in stock"
    hand.do("receiving_done", receiving=r["id"])
    todo = owner.get("/api/todo")
    assert [(t["type"], t["link"]) for t in todo["items"]] == [("delivery", f"/in/{r['id']}")]
    assert "R-" in todo["items"][0]["title"]
    assert hand.get("/api/todo") == {"items": [], "n": 0, "questions": 0}
    assert hand.do("receiving_verify", 403, receiving=r["id"])
    owner.do("receiving_verify", receiving=r["id"])
    have = {s["name"]: s for s in owner.get("/api/stock")}["Tea"]
    assert (have["pieces"], have["damaged_pieces"]) == (288, 3), "damaged pieces are counted apart from the good cartons"
    assert [x["state"] for x in hand.get("/api/in")] == ["verified"]
    assert owner.get("/api/todo")["n"] == 0
    assert any("LEA-1234" in t or "12" in t for t in texts(owner, f"receiving:{r['id']}"))


def test_a_dispatch_needs_a_yes_and_tells_where_to_pick(owner, boss, hand, world, goods):
    soap = world.products["soap"]
    hand.do("carton_label", code=goods["first"], product=soap, pack=48, zone=world.zones["rack a"])
    d = boss.do("dispatch_create", customer=world.customer, lines=[{"product": soap, "pack": 48, "cartons": 2}], vehicle="LES-77")
    assert hand.do("dispatch_load_carton", 409, dispatch=d["id"], code=goods["first"])
    [t] = owner.get("/api/now")["todo"]
    assert (t["type"], t["text"], t["link"]) == ("dispatch", "Bismillah Store · LES-77", f"/out/{d['id']}")
    owner.do("dispatch_authorise", dispatch=d["id"])
    page = hand.get(f"/api/out/{d['id']}")
    assert page["lines"][0]["pick"] == [{"code": goods["first"], "place": "rack a"}]
    assert (page["lines"][0]["pieces"], page["run_out"]) == (96, False)
    hand.do("dispatch_load_carton", dispatch=d["id"], code=goods["first"])
    hand.do("dispatch_load_count", dispatch=d["id"], product=soap, pack=48, cartons=1)
    page = hand.get(f"/api/out/{d['id']}")
    assert [(x["wanted"], x["loaded"], x["difference"]) for x in page["compare"]] == [(96, 96, 0)]
    [row] = hand.get("/api/out")
    assert (row["cartons"], row["loaded"], row["state"]) == (2, 2, "loading")
    hand.do("dispatch_close", dispatch=d["id"])
    life = owner.get(f"/api/carton/{goods['first']}")
    assert life["state"] == "dispatched" and life["story"]
    assert hand.get(f"/api/carton/{goods['first']}")["story"] == []
    assert {s["name"]: s["pieces"] for s in owner.get("/api/stock")}["Soap"] == 20 * 48 + 10 - 96


def test_the_wanted_number_stays_visible_while_the_product_is_counted(owner, hand, world, goods):
    """Whoever loads must know how many to load, but not how many should be on the shelf."""
    soap = world.products["soap"]
    d = owner.do("dispatch_create", lines=[{"product": soap, "pack": 48, "cartons": 2}])
    owner.do("dispatch_authorise", dispatch=d["id"])
    owner.do("count_ask", product=soap, pack=48)
    [line] = hand.get(f"/api/out/{d['id']}")["lines"]
    assert (line["pieces"], line["cartons"], line["in_stock"], line["bulk_cartons"]) == (96, 2, None, None)


def test_blind_counts(owner, hand, world, goods):
    soap = world.products["soap"]
    asked = owner.do("count_ask", product=soap, pack=48)
    [row] = hand.get("/api/counts")
    assert (row["product"], row["account"], row["pack_size"]) == ("Soap", "bulk", 48)
    assert "expected" not in row
    mine = {s["name"]: s for s in hand.get("/api/stock")}["Soap"]
    assert mine["pieces"] is None and mine["counting"] is True
    assert "history" not in hand.get(f"/api/stock/{soap}")
    assert hand.get("/api/map")["counting"] is True
    shown = sum(s["pieces"] or 0 for s in hand.get("/api/stock"))
    assert hand.get("/api/now")["stock"]["pieces"] == shown, "the sum of everything does not give it away either"
    assert owner.get("/api/now")["stock"]["pieces"] == shown + 970
    for table in ("stock", "cartons"):
        assert "Soap" not in hand.raw("GET", f"/api/export/{table}").text
    assert "Soap" in owner.raw("GET", "/api/export/stock").text
    assert {s["name"]: s for s in owner.get("/api/stock")}["Soap"]["pieces"] == 970
    hand.do("count_enter", count=asked["id"], pieces=19 * 48)
    assert hand.get("/api/counts") == []
    [k] = [t for t in owner.get("/api/todo")["items"] if t["type"] == "case"]
    assert k["kind"] == "count_difference"
    case = owner.get(f"/api/case/{k['id']}")
    assert (case["count"]["counted"], case["count"]["expected"]) == (912, 960)
    owner.do("count_decide", count=asked["id"], approve=True, note="one carton was given to a customer")
    assert {s["name"]: s for s in owner.get("/api/stock")}["Soap"]["pieces"] == 922
    assert {s["name"]: s for s in hand.get("/api/stock")}["Soap"]["pieces"] == 922


def test_one_product_tells_its_whole_story(owner, world, goods):
    soap = world.products["soap"]
    page = owner.get(f"/api/stock/{soap}")
    assert page["stock"]["pieces"] == 970
    assert page["packs"] == [{"pack_size": 48, "cartons": 20, "pieces": 960}]
    assert page["history"][-1]["pieces"] == 970
    assert page["events"] and page["product"]["name"] == "Soap"
    owner.get("/api/stock/not-an-id", 404)
    owner.get(f"/api/stock/{world.zones['gate']}", 404)


def test_tables_for_excel_cannot_run_formulas(owner, world, goods):
    owner.post("/api/supplier", {"name": '=HYPERLINK("http://x","y")'})
    r = owner.raw("GET", "/api/export/suppliers")
    assert r.text.startswith("\ufeffSupplier,") and "\r\n\"'=HYPERLINK(" in r.text
    assert 'filename="suppliers-' in r.headers["content-disposition"]
    book = owner.raw("GET", "/api/export/book").text.splitlines()
    assert book[0].endswith("Seal") and len(book[-1].rsplit(",", 1)[1]) == 64
    ledger = owner.raw("GET", "/api/export/ledger").text
    assert "opening,Soap" in ledger and "Owner,stock.adjust" in ledger
    owner.get("/api/export/passwords", 404)
