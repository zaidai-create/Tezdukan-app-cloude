"""Invoices, deliveries against them, payments, cases and daily figures."""

from __future__ import annotations

import datetime as dt
import hashlib

import pytest

from wi.db import RuleError


def bill(w, number="KT-1", lines=(("Soap 48s", "soap", 10, 48, 4800_00),), total=None, supplier=True, by=None):
    """A bill as the document reader would store it: products still to be confirmed by a person."""
    db = by or w.worker
    amounts = [line[4] for line in lines]
    with db.tx() as tx:
        doc = tx.insert("document", {"source": "whatsapp", "sha256": hashlib.sha256(f"{number}{lines}".encode()).digest(), "mime": "image/jpeg", "path": "x", "bytes": 1})
        inv = tx.insert("invoice", {"document_id": doc["id"], "supplier_id": w.supplier if supplier else None, "number": number, "total_paisa": total or sum(amounts)})
        for pos, (text, product, cartons, pack, amount) in enumerate(lines):
            tx.insert("invoice_line", {"invoice_id": inv["id"], "pos": pos, "description": text, "product_id": w.products[product] if product else None, "cartons": cartons, "pack_size": pack, "amount_paisa": amount})
    return inv["id"]


def deliver(w, lines, invoice=None):
    r = w.app.call("receiving_open", w.hand, w.supplier, invoice)["id"]
    for product, pack, cartons, *rest in lines:
        w.app.call("receiving_count", w.hand, r, w.products[product], pack, cartons, *rest)
    w.app.call("receiving_done", w.hand, r)
    w.app.call("receiving_verify", w.owner, r, None)
    return r


def cases(w, kind=None):
    return w.app.all('select * from wi."case" where state = \'open\' and (%s::text is null or kind = %s) order by weight desc', (kind, kind))


def refused(code):
    return pytest.raises(RuleError, check=lambda e: e.code == code)


# --- who may know what ---------------------------------------------------------------------------


def test_a_pin_is_kept_the_way_other_programs_would_compute_it(world):
    for secret, salt, rounds in (("482913", b"\x01" * 16, 1), ("4826", bytes(range(16)), 777), ("0" * 90, b"salt", 3)):
        kept = world.admin.value("select wi._stretch(%s, %s, %s)", (secret, salt, rounds))
        assert bytes(kept) == hashlib.pbkdf2_hmac("sha256", secret.encode(), salt, rounds)
    a, b = (world.admin.value("select wi._pin_hash('482913', 'owner')") for _ in range(2))
    assert a != b, "two people with the same PIN must not look alike"
    fits = lambda pin, kept: world.admin.value("select wi._pin_fits(%s, %s)", (pin, kept))  # noqa: E731
    assert fits("482913", a)
    assert fits("482913", b)
    assert not any(fits(pin, a) for pin in ("482914", "", None, a))
    assert not any(fits("482913", kept) for kept in (None, "", "482913"))


def test_the_database_needs_no_extension(world):
    """So that a warehouse runs on the smallest PostgreSQL, and its backup fits on every other one."""
    assert [r["extname"] for r in world.admin.all("select extname from pg_extension")] == ["plpgsql"]


def test_the_web_server_never_sees_a_pin_hash(world):
    me = world.app.call("me", world.owner)
    assert me["name"] == "Owner" and "stock.adjust" in me["can"] and "pin_hash" not in me
    for sql in ("select pin_hash from wi.person", "select * from wi.actor('x')", "select token_hash from wi.session"):
        with pytest.raises(Exception, match="permission denied"):
            world.app.all(sql)


def test_me_refuses_an_unknown_token(world):
    with refused("WI001"):
        world.app.call("me", "nobody")


# --- invoices ------------------------------------------------------------------------------------


def test_a_bill_adds_no_stock(world):
    world.app.call("invoice_confirm", world.owner, bill(world))
    assert world.stock("soap")["pieces"] == 0
    row = world.app.one("select status from wi.invoice_status")
    assert row["status"] == "waiting_for_goods"


@pytest.mark.parametrize("who", ["app", "worker"])
def test_no_program_can_confirm_a_bill_by_itself(world, who):
    inv = bill(world)
    with pytest.raises(Exception, match="permission denied"):
        getattr(world, who).run("update wi.invoice set state = 'confirmed', confirmed_by = %s where id = %s", (world.people["owner"], inv))


def test_a_bill_needs_supplier_and_products_before_it_is_confirmed(world):
    with refused("WI005"):
        world.app.call("invoice_confirm", world.owner, bill(world, supplier=False))
    with refused("WI005"):
        world.app.call("invoice_confirm", world.owner, bill(world, "KT-2", lines=(("Unknown thing", None, 1, 12, 100),)))


def test_confirming_teaches_the_suppliers_words(world):
    world.app.call("invoice_confirm", world.owner, bill(world, lines=(("SOAP  48's (Red)", "soap", 10, 48, 4800_00),)))
    row = world.app.one("select * from wi.product_alias")
    assert row["text_norm"] == "soap 48 s red" and str(row["product_id"]) == world.products["soap"] and row["pack_size"] == 48
    world.app.call("invoice_confirm", world.owner, bill(world, "KT-2", lines=(("soap 48's  red", "tea", 1, 24, 100),)))
    row = world.app.one("select * from wi.product_alias")
    assert str(row["product_id"]) == world.products["tea"] and row["times_used"] == 2, "the latest confirmation wins"


def test_the_same_bill_number_counts_once(world):
    world.app.call("invoice_confirm", world.owner, bill(world, "KT/77"))
    again = bill(world, "kt 77", lines=(("Tea", "tea", 1, 24, 5),))
    with refused("WI004"):
        world.app.call("invoice_confirm", world.owner, again)


def test_a_confirmed_bill_cannot_be_edited(world):
    inv = bill(world)
    world.app.call("invoice_confirm", world.owner, inv)
    for sql in ("update wi.invoice set total_paisa = 1 where id = %s", "update wi.invoice_line set cartons = 99 where invoice_id = %s", "delete from wi.invoice_line where invoice_id = %s"):
        with refused("WI004"):
            world.app.run(sql, (inv,))


def test_a_worker_cannot_confirm_a_bill(world):
    with refused("WI002"):
        world.app.call("invoice_confirm", world.hand, bill(world))


def test_a_bill_with_received_goods_cannot_be_cancelled(world):
    inv = bill(world)
    world.app.call("invoice_confirm", world.owner, inv)
    deliver(world, [("soap", 48, 10)], inv)
    with refused("WI004"):
        world.app.call("invoice_cancel", world.owner, inv, "wrong")


# --- 100 on paper, 98 at the door ----------------------------------------------------------------


def test_short_delivery_opens_a_case_with_the_value(world):
    inv = bill(world, lines=(("Soap", "soap", 100, 48, 48000_00), ("Tea", "tea", 5, 24, 1200_00)))
    world.app.call("invoice_confirm", world.owner, inv)
    deliver(world, [("soap", 48, 98), ("tea", 24, 5)], inv)
    [k] = cases(world, "delivery_difference")
    [line] = k["data"]["lines"]
    assert line["invoiced"] == 4800 and line["received"] == 98 * 48 and line["difference"] == -96
    assert line["value_paisa"] == -960_00, "2 cartons of 48 at Rs 10 a piece"
    assert world.app.one("select status from wi.invoice_status")["status"] == "difference"
    assert world.stock("soap")["pieces"] == 98 * 48, "stock is what was counted, not what the bill says"
    assert world.app.one("select claim_paisa, owed_paisa from wi.supplier_account")["claim_paisa"] == 960_00


def test_the_case_closes_itself_when_the_missing_goods_arrive(world):
    inv = bill(world, lines=(("Soap", "soap", 10, 48, 4800_00),))
    world.app.call("invoice_confirm", world.owner, inv)
    deliver(world, [("soap", 48, 8)], inv)
    assert cases(world, "delivery_difference")
    deliver(world, [("soap", 48, 2)], inv)
    assert not cases(world, "delivery_difference")
    assert world.app.one("select status from wi.invoice_status")["status"] == "matched"


def test_goods_that_are_not_on_the_bill_are_shown(world):
    inv = bill(world, lines=(("Soap", "soap", 1, 48, 480_00),))
    world.app.call("invoice_confirm", world.owner, inv)
    deliver(world, [("soap", 48, 1), ("tea", 24, 3)], inv)
    [k] = cases(world, "delivery_difference")
    assert [(x["product"], x["difference"]) for x in k["data"]["lines"]] == [(world.products["tea"], 72)]


def test_a_bill_that_comes_after_the_truck_is_compared_when_linked(world):
    r = deliver(world, [("soap", 48, 9)])
    inv = bill(world, lines=(("Soap", "soap", 10, 48, 4800_00),))
    world.app.call("invoice_confirm", world.owner, inv)
    assert not cases(world, "delivery_difference")
    world.app.call("receiving_link_invoice", world.owner, r, inv)
    assert cases(world, "delivery_difference")
    world.app.call("receiving_link_invoice", world.owner, r, None)
    assert world.app.one("select status from wi.invoice_status")["status"] == "waiting_for_goods"


def test_damaged_pieces_are_claimed_and_not_sellable(world):
    inv = bill(world, lines=(("Soap", "soap", 1, 48, 480_00),))
    world.app.call("invoice_confirm", world.owner, inv)
    deliver(world, [("soap", 48, 0, 44, 4)], inv)
    s = world.stock("soap")
    assert s["pieces"] == 44 and s["damaged_pieces"] == 4
    assert world.app.one("select claim_paisa from wi.supplier_account")["claim_paisa"] == 40_00


# --- receiving details ---------------------------------------------------------------------------


def test_a_label_can_be_taken_off_again_before_approval(world):
    code = world.labels(1)[0]
    r = world.app.call("receiving_open", world.hand, world.supplier)["id"]
    world.app.call("receiving_label", world.hand, r, code, world.products["soap"], 48, world.zones["receiving"])
    world.app.call("receiving_unlabel", world.hand, r, code)
    assert world.app.one("select cartons from wi.receiving_line")["cartons"] in (0, 1)
    world.app.call("receiving_count", world.hand, r, world.products["soap"], 48, 0)


def test_a_cancelled_delivery_adds_nothing(world):
    code = world.labels(1)[0]
    r = world.app.call("receiving_open", world.hand, world.supplier)["id"]
    world.app.call("receiving_label", world.hand, r, code, world.products["soap"], 48)
    world.app.call("receiving_cancel", world.owner, r, "wrong truck")
    assert world.stock("soap")["pieces"] == 0
    assert world.app.one("select state from wi.carton")["state"] == "void"


# --- payments ------------------------------------------------------------------------------------


def test_payments_and_what_is_owed(world):
    inv = bill(world)
    world.app.call("invoice_confirm", world.owner, inv)
    p = world.app.call("payment_record", world.owner, world.supplier, 1000_00, inv)
    assert world.app.one("select owed_paisa from wi.supplier_account")["owed_paisa"] == 3800_00
    world.app.call("payment_undo", world.owner, p["id"])
    assert world.app.one("select owed_paisa from wi.supplier_account")["owed_paisa"] == 4800_00
    with refused("WI004"):
        world.app.call("payment_undo", world.owner, p["id"])
    with refused("WI002"):
        world.app.call("payment_record", world.supervisor, world.supplier, 5)


def test_stock_is_valued_at_the_latest_confirmed_price(world):
    world.app.call("invoice_confirm", world.owner, bill(world, "A", lines=(("Soap", "soap", 10, 48, 4800_00),)))
    assert world.app.one("select piece_cost_paisa from wi.product_cost")["piece_cost_paisa"] == 10_00
    deliver(world, [("soap", 48, 10)])
    assert world.app.one("select value_paisa from wi.stock_value where pieces > 0")["value_paisa"] == 4800_00


# --- cases ---------------------------------------------------------------------------------------


def test_a_case_is_opened_once_and_closed_by_a_person(world):
    subject = world.products["soap"]
    first = world.worker.call("case_open", "count_difference", "product", subject, '{"a": 1}', 1.0, "{}")
    again = world.worker.call("case_open", "count_difference", "product", subject, '{"a": 2}', 2.0, "{}")
    assert first == again and len(cases(world)) == 1 and cases(world)[0]["data"] == {"a": 2}
    with refused("WI002"):
        world.app.call("case_close", world.hand, first, "counted_again", None)
    world.app.call("case_close", world.owner, first, "counted_again", "was behind the shelf")
    assert not cases(world)
    with refused("WI004"):
        world.app.call("case_close", world.owner, first, "x", None)


def test_the_camera_process_cannot_close_a_case_as_a_person(world):
    k = world.worker.call("case_open", "count_difference", "product", world.products["soap"], "{}", 1.0, "{}")
    with pytest.raises(Exception, match="permission denied"):
        world.worker.call("case_close", world.owner, k, "fine", None)
    with pytest.raises(Exception, match="permission denied"):
        world.worker.run("update wi.\"case\" set state = 'closed'")


# --- the gate day --------------------------------------------------------------------------------


def test_the_gate_day_puts_records_next_to_sightings(world):
    deliver(world, [("soap", 48, 3)])
    now = dt.datetime.now(dt.UTC)
    cam = world.app.one("insert into wi.camera (name, main_url, sub_url, is_gate) values ('Gate', 'x', 'y', true) returning id")["id"]
    with world.worker.tx() as tx:
        tx.insert("movement", {"started_at": now, "ended_at": now, "direction": "in", "cartons": 2, "score": 0.99, "verdict": "auto_yes"})
        tx.insert("movement", {"started_at": now, "ended_at": now, "direction": "out", "cartons": 1, "score": 0.6})
        tx.insert("camera_gap", {"camera_id": cam, "status": "offline", "from_at": now - dt.timedelta(minutes=5), "to_at": now})
    today = world.app.value("select (now() at time zone 'Asia/Karachi')::date")
    day = world.app.one("select * from wi.gate_day(%s)", (today,))
    assert (day["recorded_in"], day["seen_in"], day["seen_out"], day["unsure"]) == (3, 2, 0, 1)
    assert day["gate_blind_minutes"] >= 4 or now.astimezone(dt.timezone(dt.timedelta(hours=5))).hour == 0
