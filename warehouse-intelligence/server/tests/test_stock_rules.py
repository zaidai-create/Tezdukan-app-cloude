"""The promises about stock: it changes only with a permitted person's approval, and it always adds up."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest

from wi.db import RuleError


def receive(w, product="soap", pack=48, cartons=10, labelled=0, loose=0, damaged=0, invoice=None) -> dict:
    r = w.app.call("receiving_open", w.hand, w.supplier, invoice, None, None)
    codes = w.labels(labelled) if labelled else []
    for code in codes:
        w.app.call("receiving_label", w.hand, r["id"], code, w.products[product], pack, None)
    w.app.call("receiving_count", w.hand, r["id"], w.products[product], pack, cartons, loose, damaged)
    w.app.call("receiving_done", w.hand, r["id"])
    done = w.app.call("receiving_verify", w.supervisor, r["id"], None)
    return {**done, "codes": codes}


def ledger_total(w) -> list[dict]:
    return w.admin.all("select product_id, sum(pieces)::int s from wi.ledger_entry group by 1 having sum(pieces) <> 0")


class TestSignIn:
    def test_wrong_pin_is_refused_and_remembered(self, world):
        result = world.app.call("sign_in", world.people["hand"], "0000", "x" * 40, None)
        assert result == {"ok": False, "wait": 0}

    def test_guessing_is_slowed_down(self, world):
        for _ in range(4):
            world.app.call("sign_in", world.people["hand"], "1111", "x" * 40, None)
        locked = world.app.call("sign_in", world.people["hand"], "4826", "y" * 40, None)
        assert not locked["ok"]
        assert 0 < locked["wait"] <= 30

    @pytest.mark.parametrize("pin", ["1234", "7777", "12", "4321", "abcd"])
    def test_easy_pins_are_refused(self, world, pin):
        with pytest.raises(RuleError) as e:
            world.app.call("person_save", world.owner, None, "New", "worker", None, "en", None, True, pin)
        assert e.value.code == "WI005"

    def test_person_who_left_is_signed_out(self, world):
        world.app.call("person_save", world.owner, world.people["hand"], "Hand", "worker", None, "en", None, False, None)
        with pytest.raises(RuleError) as e:
            world.app.call("receiving_open", world.hand, None, None, None, None)
        assert e.value.code == "WI001"

    def test_last_owner_cannot_be_removed(self, world):
        with pytest.raises(RuleError):
            world.app.call("person_save", world.owner, world.people["owner"], "Owner", "worker", None, "en", None, True, None)

    def test_setup_works_only_once(self, world):
        with pytest.raises(RuleError):
            world.app.call("setup", "Second", "Intruder", "918273", None)


class TestNobodyElseCanChangeStock:
    """These run with the real database accounts of the web server and of the AI processes."""

    @pytest.mark.parametrize("table", ["ledger_tx", "ledger_entry", "balance", "authorisation", "event", "session", "permission", "label_fact", "carton", "person", "stock_count", "receiving", "dispatch", "payment"])
    @pytest.mark.parametrize("role", ["app", "worker"])
    def test_protected_tables_cannot_be_written(self, world, role, table):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            getattr(world, role).run(f"insert into wi.{table} default values")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            getattr(world, role).run(f"delete from wi.{table}")

    @pytest.mark.parametrize("call", ["receiving_verify(null, null, null)", "dispatch_close(null, null, null)", "stock_opening(null, null, 1, 1, 1)", "count_decide(null, null, true, null)", "sign_in(null, null, null, null, 1)", "question_answer(null, null, 'yes')", "question_answer_by_phone(null, null, 'yes')", "movement_review(null, null, 'yes')", "_post('adjust', null, null, null, '[]')", "_authorise(null, null, null, null)", "_label('carry', 'movement', null, true, null, null)"])
    def test_ai_processes_have_no_stock_or_answer_functions(self, world, call):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            world.worker.run(f"select wi.{call}")

    @pytest.mark.parametrize("call", ["_post('adjust', null, null, null, '[]')", "_authorise(null, null, null, null)", "_event('x', null, null, null)", "_movement_answer(null, 'yes', null, null)", "_carton_by_code('x')"])
    def test_web_server_cannot_reach_internal_functions(self, world, call):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            world.app.run(f"select wi.{call}")

    def test_no_token_no_stock(self, world):
        for token in ("", "wrong", None):
            with pytest.raises(RuleError) as e:
                world.app.call("stock_opening", token, world.products["soap"], 48, 1, 0)
            assert e.value.code == "WI001"

    def test_worker_role_cannot_approve(self, world):
        r = world.app.call("receiving_open", world.hand, None, None, None, None)
        world.app.call("receiving_count", world.hand, r["id"], world.products["soap"], 48, 2, 0, 0)
        world.app.call("receiving_done", world.hand, r["id"])
        with pytest.raises(RuleError) as e:
            world.app.call("receiving_verify", world.hand, r["id"], None)
        assert e.value.code == "WI002"
        assert world.stock("soap")["pieces"] == 0

    def test_even_the_database_owner_cannot_rewrite_history(self, world):
        receive(world)
        for sql in ("update wi.ledger_entry set pieces = 1", "delete from wi.ledger_tx", "delete from wi.event", "truncate wi.ledger_entry cascade"):
            with pytest.raises(RuleError):
                world.admin.run(sql)


class TestDeliveries:
    def test_counted_goods_become_stock_only_when_verified(self, world):
        r = world.app.call("receiving_open", world.hand, world.supplier, None, "LES-1234", None)
        world.app.call("receiving_count", world.hand, r["id"], world.products["tea"], 24, 5, 3, 1)
        world.app.call("receiving_done", world.hand, r["id"])
        assert world.stock("tea")["pieces"] == 0
        world.app.call("receiving_verify", world.supervisor, r["id"], None)
        s = world.stock("tea")
        assert (s["pieces"], s["bulk_cartons"], s["loose_pieces"], s["damaged_pieces"]) == (123, 5, 3, 1)
        assert ledger_total(world) == []

    def test_labelled_cartons_get_their_own_identity(self, world):
        r = receive(world, cartons=10, labelled=3)
        s = world.stock("soap")
        assert (s["pieces"], s["labelled_cartons"], s["bulk_cartons"]) == (480, 3, 7)
        c = world.app.one("select * from wi.carton where code = %s", (r["codes"][0],))
        assert (c["state"], str(c["zone_id"])) == ("sealed", world.zones["receiving"])
        assert world.app.value("select wi.carton_pieces(%s)", (c["id"],)) == 48

    def test_count_cannot_be_lower_than_labels(self, world):
        r = world.app.call("receiving_open", world.hand, None, None, None, None)
        for code in world.labels(3):
            world.app.call("receiving_label", world.hand, r["id"], code, world.products["soap"], 48, None)
        with pytest.raises(RuleError):
            world.app.call("receiving_count", world.hand, r["id"], world.products["soap"], 48, 2, 0, 0)

    def test_a_label_works_once(self, world):
        r = world.app.call("receiving_open", world.hand, None, None, None, None)
        code = world.labels(1)[0]
        world.app.call("receiving_label", world.hand, r["id"], code, world.products["soap"], 48, None)
        with pytest.raises(RuleError) as e:
            world.app.call("receiving_label", world.hand, r["id"], code, world.products["soap"], 48, None)
        assert e.value.code == "WI007"
        with pytest.raises(RuleError):
            world.app.call("receiving_label", world.hand, r["id"], "C-999999-0", world.products["soap"], 48, None)

    def test_mistyped_label_is_caught_by_the_check_digit(self, world):
        code = world.labels(1)[0]
        digits = [c for c in code if c.isdigit()]
        wrong = 0
        for i in range(len(digits)):
            for d in "0123456789":
                if d != digits[i]:
                    typo = "C-" + "".join(digits[:i] + [d] + digits[i + 1 :])
                    wrong += world.app.value("select wi.label_clean(%s)", (typo,)) is None
        assert wrong == len(digits) * 9
        assert world.app.value("select wi.label_clean(%s)", ("wi:" + code.lower().replace("-", ""),)) == code

    def test_tag_numbers_are_unique_among_cartons_inside(self, world):
        world.app.all("select wi.labels_print(%s, 1000)", (world.owner,))
        world.app.all("select wi.labels_print(%s, 1000)", (world.owner,))
        world.app.all("select wi.labels_print(%s, 200)", (world.owner,))
        row = world.app.one("select count(*) n, count(tag) t, count(distinct tag) d from wi.label")
        assert (row["n"], row["t"], row["d"]) == (2200, 2115, 2115)  # the last 85 carry a QR code only


class TestCartonsAndPieces:
    def test_opening_and_taking_keeps_both_counts_in_step(self, world):
        code = receive(world, "soap", 48, 1, labelled=1)["codes"][0]
        with pytest.raises(RuleError):
            world.app.call("carton_take", world.hand, code, 5, None, None)  # still sealed
        world.app.call("carton_open", world.hand, code)
        world.app.call("carton_take", world.hand, code, 5, None, None)
        s = world.stock("soap")
        assert (s["pieces"], s["open_cartons"], s["open_pieces"], s["loose_pieces"]) == (48, 1, 43, 5)
        world.app.call("carton_take", world.hand, code, -2, None, None)  # put two back
        assert world.stock("soap")["open_pieces"] == 45
        with pytest.raises(RuleError) as e:
            world.app.call("carton_take", world.hand, code, 46, None, None)
        assert e.value.code == "WI006"
        world.app.call("carton_take", world.hand, code, 45, None, None)
        assert world.app.value("select state from wi.carton where code = %s", (code,)) == "empty"
        assert world.stock("soap")["pieces"] == 48
        assert ledger_total(world) == []

    def test_repacking_between_cartons(self, world):
        a, b = receive(world, "tea", 24, 2, labelled=2)["codes"]
        for code in (a, b):
            world.app.call("carton_open", world.hand, code)
        world.app.call("carton_take", world.hand, a, 10, None, b)
        pieces = {r["code"]: r["n"] for r in world.app.all("select code, wi.carton_pieces(id) n from wi.carton")}
        assert pieces == {a: 14, b: 34}

    def test_label_a_carton_already_in_stock(self, world):
        receive(world, "tea", 24, 3)
        code = world.labels(1)[0]
        world.app.call("carton_label", world.hand, code, world.products["tea"], 24, world.zones["rack a"])
        s = world.stock("tea")
        assert (s["bulk_cartons"], s["labelled_cartons"], s["pieces"]) == (2, 1, 72)
        with pytest.raises(RuleError):  # there is no unlabelled carton of 12
            world.app.call("carton_label", world.hand, world.labels(1)[0], world.products["tea"], 12, None)

    def test_move_is_remembered(self, world):
        code = receive(world, "tea", 24, 1, labelled=1)["codes"][0]
        world.app.call("carton_move_to", world.hand, code, world.zones["rack b"])
        moves = world.app.all("select z.name from wi.carton_move m left join wi.zone z on z.id = m.to_zone_id order by m.id")
        assert [m["name"] for m in moves] == ["receiving", "rack b"]

    def test_undo_restores_exactly(self, world):
        receive(world, "tea", 24, 2)
        tx = world.app.call("bulk_open", world.hand, world.products["tea"], 24, 1)
        assert world.stock("tea")["loose_pieces"] == 24
        with pytest.raises(RuleError):
            world.app.call("stock_reverse", world.hand, tx, "mistake")
        world.app.call("stock_reverse", world.owner, tx, "mistake")
        s = world.stock("tea")
        assert (s["loose_pieces"], s["bulk_cartons"]) == (0, 2)
        with pytest.raises(RuleError):
            world.app.call("stock_reverse", world.owner, tx, "again")


class TestCounts:
    def test_difference_needs_approval(self, world):
        receive(world, "tea", 24, 2, loose=10)
        k = world.worker.call("count_ask", world.products["tea"], "loose", None, None, "spot_check")
        got = world.app.call("count_enter", world.hand, k, 8)
        assert (got["state"], got["expected"], got["counted"]) == ("counted", 10, 8)
        assert world.stock("tea")["loose_pieces"] == 10
        with pytest.raises(RuleError):
            world.app.call("count_decide", world.hand, k, True, None)
        world.app.call("count_decide", world.owner, k, True, "checked")
        assert world.stock("tea")["loose_pieces"] == 8

    def test_stock_moved_between_count_and_approval(self, world):
        receive(world, "tea", 24, 2, loose=10)
        k = world.app.call("count_ask", world.products["tea"], "loose", None, None, "asked")
        world.app.call("count_enter", world.hand, k, 8)
        world.app.call("bulk_open", world.hand, world.products["tea"], 24, 1)  # 24 more loose pieces
        world.app.call("count_decide", world.owner, k, True, None)
        assert world.stock("tea")["loose_pieces"] == 32

    def test_matching_count_closes_itself(self, world):
        receive(world, "tea", 24, 2)
        k = world.app.call("count_ask", world.products["tea"], "bulk", None, 24, "asked")
        assert world.app.call("count_enter", world.hand, k, 48)["state"] == "agreed"


class TestDispatch:
    def make(self, w, cartons=2, loose=0, product="soap", pack=48) -> dict:
        return w.app.call("dispatch_create", w.supervisor, w.customer, [{"product": w.products[product], "pack": pack, "cartons": cartons, "loose": loose}], None, None, None)

    def test_exact_load_closes_on_the_owners_approval(self, world):
        codes = receive(world, cartons=4, labelled=1)["codes"]
        d = self.make(world)
        with pytest.raises(RuleError):
            world.app.call("dispatch_load_carton", world.hand, d["id"], codes[0])  # not approved yet
        with pytest.raises(RuleError):
            world.app.call("dispatch_authorise", world.supervisor, d["id"], 24)
        world.app.call("dispatch_authorise", world.owner, d["id"], 24)
        world.app.call("dispatch_load_carton", world.hand, d["id"], codes[0])
        world.app.call("dispatch_load_count", world.hand, d["id"], world.products["soap"], 48, 1, 0)
        closed = world.app.call("dispatch_close", world.hand, d["id"], None)
        assert closed["state"] == "closed"
        assert world.stock("soap")["pieces"] == 96
        used = world.admin.one("select a.person_id, a.action from wi.ledger_tx t join wi.authorisation a on a.id = t.authorisation_id where t.id = %s", (closed["tx_id"],))
        assert (str(used["person_id"]), used["action"]) == (world.people["owner"], "dispatch.authorise")
        assert world.app.value("select state from wi.carton where code = %s", (codes[0],)) == "dispatched"

    def test_a_difference_needs_the_owner(self, world):
        receive(world, cartons=4)
        d = self.make(world, cartons=2)
        world.app.call("dispatch_authorise", world.owner, d["id"], 24)
        world.app.call("dispatch_load_count", world.hand, d["id"], world.products["soap"], 48, 3, 0)
        with pytest.raises(RuleError) as e:
            world.app.call("dispatch_close", world.hand, d["id"], None)
        assert e.value.code == "WI008"
        assert world.stock("soap")["pieces"] == 192
        world.app.call("dispatch_ask_owner", world.hand, d["id"], "customer took one more")
        assert world.app.value("select count(*) from wi.case where kind = 'dispatch_difference' and state = 'open'") == 1
        world.app.call("dispatch_close", world.owner, d["id"], "agreed by phone")
        assert world.stock("soap")["pieces"] == 48
        assert world.app.value("select count(*) from wi.case where state = 'open'") == 0

    def test_cannot_approve_more_than_there_is(self, world):
        receive(world, cartons=1)
        with pytest.raises(RuleError) as e:
            world.app.call("dispatch_authorise", world.owner, self.make(world, cartons=2)["id"], 24)
        assert e.value.code == "WI006"

    def test_wrong_product_and_double_loading_are_refused(self, world):
        soap = receive(world, "soap", 48, 1, labelled=1)["codes"][0]
        tea = receive(world, "tea", 24, 1, labelled=1)["codes"][0]
        first, second = self.make(world, 1), self.make(world, 1)
        for d in (first, second):
            world.app.call("dispatch_authorise", world.owner, d["id"], 24)
        with pytest.raises(RuleError):
            world.app.call("dispatch_load_carton", world.hand, first["id"], tea)
        world.app.call("dispatch_load_carton", world.hand, first["id"], soap)
        with pytest.raises(RuleError):
            world.app.call("dispatch_load_carton", world.hand, second["id"], soap)

    def test_expired_approval_does_not_count(self, world):
        receive(world, cartons=2)
        d = self.make(world, 1)
        world.app.call("dispatch_authorise", world.owner, d["id"], 1)
        world.admin.run("update wi.dispatch set valid_until = now() - interval '1 minute' where id = %s", (d["id"],))
        with pytest.raises(RuleError) as e:
            world.app.call("dispatch_load_count", world.hand, d["id"], world.products["soap"], 48, 1, 0)
        assert e.value.code == "WI008"

    def test_two_people_cannot_ship_the_last_carton_twice(self, world):
        receive(world, cartons=1)
        ids = []
        for _ in range(2):
            d = self.make(world, 1)
            world.app.call("dispatch_authorise", world.owner, d["id"], 24)
            world.app.call("dispatch_load_count", world.hand, d["id"], world.products["soap"], 48, 1, 0)
            ids.append(d["id"])

        def close(i):
            try:
                world.app.call("dispatch_close", world.hand, i, None)
                return "ok"
            except RuleError as e:
                return e.code

        with ThreadPoolExecutor(2) as pool:
            assert sorted(pool.map(close, ids)) == ["WI006", "ok"]
        assert world.stock("soap")["pieces"] == 0


class TestLedgerCannotGoWrong:
    def test_unbalanced_entry_is_refused(self, world):
        receive(world)
        with pytest.raises(RuleError), world.admin.tx() as tx:
            auth = tx.value("select wi._authorise(%s, 'stock.adjust', 'product', null)", (world.owner,))
            number = tx.value("insert into wi.ledger_tx (kind, authorisation_id) values ('adjust', %s) returning id", (auth,))
            tx.run("insert into wi.ledger_entry (tx_id, product_id, account, pieces) values (%s, %s, 'loose', 5)", (number, world.products["soap"]))

    def test_an_approval_cannot_be_used_twice(self, world):
        receive(world)
        with pytest.raises(psycopg.errors.UniqueViolation):
            world.admin.run("insert into wi.ledger_tx (kind, authorisation_id) select 'adjust', authorisation_id from wi.ledger_tx limit 1")

    def test_balances_always_equal_the_ledger(self, world):
        codes = receive(world, "tea", 24, 5, labelled=2, loose=7, damaged=2)["codes"]
        world.app.call("carton_open", world.hand, codes[0])
        world.app.call("carton_take", world.hand, codes[0], 9, None, None)
        world.app.call("stock_damage", world.owner, world.products["tea"], 3, "wet", None, None)
        world.app.call("stock_return", world.owner, "in", world.products["tea"], 4, "wrong item", None, None, world.customer)
        world.app.call("stock_opening", world.owner, world.products["soap"], 48, 2, 5)
        wrong = world.admin.all("""
            select * from (select product_id, account, carton_id, pack_size, sum(pieces)::int s from wi.ledger_entry group by 1,2,3,4) l
              full join wi.balance b on b.product_id = l.product_id and b.account = l.account
                and b.carton_id is not distinct from l.carton_id and b.pack_size is not distinct from l.pack_size
             where coalesce(l.s, 0) <> coalesce(b.pieces, 0)""")
        assert wrong == []
        assert ledger_total(world) == []


class TestEventLog:
    def test_chain_is_intact_and_breaks_when_touched(self, world):
        receive(world, cartons=2, labelled=1)
        assert world.app.value("select wi.event_chain_broken_at()") is None
        with world.admin.tx() as tx:
            tx.run("alter table wi.event disable trigger permanent")
            tx.run("""update wi.event set data = data || '{"cartons": 99}' where id = 3""")
            tx.run("alter table wi.event enable trigger permanent")
        assert world.app.value("select wi.event_chain_broken_at()") == 3

    def test_removed_row_is_noticed(self, world):
        receive(world)
        with world.admin.tx() as tx:
            tx.run("alter table wi.event disable trigger permanent")
            tx.run("alter table wi.event_link disable trigger permanent")
            tx.run("delete from wi.event_link where event_id = 4")
            tx.run("delete from wi.event where id = 4")
        assert world.app.value("select wi.event_chain_broken_at()") == 5

    def test_machine_cannot_sign_as_a_person(self, world):
        with pytest.raises(RuleError):
            world.worker.call("event_from_machine", "person", "x", None, None)

    def test_parallel_writers_keep_one_chain(self, world):
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(lambda n: world.worker.call("event_from_machine", "camera", f"k{n}", None, None), range(40)))
        assert world.app.value("select wi.event_chain_broken_at()") is None
