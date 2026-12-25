"""The web server from outside: who may see and do what, and that every page of it answers."""

from __future__ import annotations

import datetime as dt
import uuid

from web import Phone, web

from wi.api.base import COOKIE

READS = [
    "/api/me", "/api/now", "/api/todo", "/api/questions", "/api/cases", "/api/movements", "/api/events", "/api/search?q=soap", "/api/notices", "/api/stock", "/api/cartons", "/api/in", "/api/out", "/api/counts",
    "/api/products", "/api/customers", "/api/places", "/api/map", "/api/bills", "/api/suppliers", "/api/cameras", "/api/labels", "/api/people", "/api/rights", "/api/reports/flow", "/api/reports/money",
    "/api/learning", "/api/site", "/api/system", "/api/system/seal", "/api/blind", *(f"/api/export/{x}" for x in ("stock", "cartons", "ledger", "bills", "payments", "suppliers", "movements", "book")),
]
DAY = f"{dt.datetime.now(dt.UTC):%Y-%m-%d}"


def test_every_page_answers_in_an_empty_warehouse(owner):
    for path in [*READS, f"/api/reports/day/{DAY}", f"/api/replay/{DAY}", "/api/bills?show=check", "/api/bills?show=unpaid&q=abc", "/api/movements?state=unsure", "/api/cases?state=closed"]:
        r = owner.raw("GET", path)
        assert r.status_code == 200, (path, r.status_code, r.text[:500])


def test_a_worker_sees_the_floor_but_no_money_and_no_video(hand, world, owner):
    may = {p: hand.raw("GET", p).status_code for p in READS}
    assert {p for p, code in may.items() if code == 200} == {"/api/me", "/api/now", "/api/todo", "/api/notices", "/api/stock", "/api/cartons", "/api/in", "/api/out", "/api/counts", "/api/products", "/api/places", "/api/map", "/api/suppliers",
                                                             "/api/export/stock", "/api/export/cartons"}
    assert set(may.values()) == {200, 403}
    assert "owed_paisa" in owner.get("/api/suppliers")[0]
    assert "owed_paisa" not in hand.get("/api/suppliers")[0]
    assert "value_paisa" in owner.get("/api/stock")[0]
    assert "value_paisa" not in hand.get("/api/stock")[0]
    assert "feed" not in hand.get("/api/now")
    assert "Value, Rs" not in hand.raw("GET", "/api/export/stock").text


def test_nobody_without_a_sign_in_gets_anything(server):
    stranger = Phone(server, None)
    for path in READS:
        assert stranger.raw("GET", path).status_code == 401, path
    assert stranger.post("/api/do/stock_opening", {}, 401)["code"] == "WI001"
    assert Phone(server, "x" * 43).get("/api/me", 401)["message"] == "Please sign in again."
    door = stranger.get("/api/door")
    assert door["ready"] and door["site"] == "Test godown" and {p["name"] for p in door["people"]} == {"Owner", "Supervisor", "Hand"}
    assert not any("pin" in k or "phone" in k for p in door["people"] for k in p)


def test_signing_in_and_out(server, world):
    me = Phone(server, None)
    r = me.raw("POST", "/api/sign-in", json={"person": world.people["owner"], "pin": "482913"})
    assert r.status_code == 200
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie and "Secure" not in cookie
    me.token = r.cookies[COOKIE]
    server.cookies.clear()
    assert me.get("/api/me")["person"]["name"] == "Owner"
    me.post("/api/sign-out")
    server.cookies.clear()
    me.get("/api/me", 401)


def test_wrong_pins_make_it_wait(server, world):
    me = Phone(server, None)
    for _ in range(4):
        assert me.post("/api/sign-in", {"person": world.people["hand"], "pin": "0000"}, 401)["message"] == "The PIN is not right."
    waits = me.post("/api/sign-in", {"person": world.people["hand"], "pin": "4826"}, 429)
    assert waits["detail"]["wait"] > 0


def test_doing_things_goes_through_the_rules_of_the_database(owner, hand, world):
    soap = world.products["soap"]
    done = owner.do("stock_opening", product=soap, pack=48, cartons=10)
    assert done is None or done
    assert owner.get("/api/stock")[0]["pieces"] is not None
    assert {r["name"]: r["pieces"] for r in owner.get("/api/stock")}["Soap"] == 480
    no = hand.do("stock_opening", 403, product=soap, pack=48, cartons=10)
    assert no["code"] == "WI002"
    assert owner.do("stock_opening", 422, product=soap, pack=0, cartons=10)["detail"]["fields"] == ["pack"]
    assert owner.do("stock_opening", 422, product=soap, cartons=1, secret=1)["code"] == "WI005"
    assert owner.do("drop_everything", 404)["code"] == "WI003"
    assert owner.do("event_from_machine", 404)["code"] == "WI003"


def test_a_repeated_request_is_done_once(owner, world):
    key = {"X-Request-Key": str(uuid.uuid4())}
    first = owner.do("dispatch_create", headers=key, customer=world.customer, lines=[{"product": world.products["soap"], "pack": 48, "cartons": 2}])
    again = owner.do("dispatch_create", headers=key, customer=world.customer, lines=[{"product": world.products["soap"], "pack": 48, "cartons": 2}])
    assert first == again
    assert len(owner.get("/api/out")) == 1
    # The same key for something else is a mistake of the program that sent it.
    owner.do("dispatch_ask_owner", 422, headers=key, dispatch=str(uuid.uuid4()))


def test_messages_come_in_the_readers_language(owner):
    r = owner.raw("GET", "/api/carton/C-000001-1", headers={"X-Lang": "ur"})
    assert r.status_code == 404
    assert r.json()["error"]["message"] != "This was not found."
    assert owner.get("/api/carton/C-000001-1?lang=en", 404)["message"] == "This was not found."


def test_the_guard_at_the_front(server, world, owner, tmp_path):
    get = server.get
    cookie = {"Cookie": f"{COOKIE}={world.owner}"}
    # Another website cannot point its own name at this computer.
    assert get("/api/door", headers={"Host": "evil.example"}).status_code == 421
    for host in ("192.168.1.5:8080", "localhost:8080", "warehouse", "warehouse.local", "box.tail1234.ts.net", "[fd00::5]:8080"):
        assert get("/api/door", headers={"Host": host}).status_code == 200, host
    # A form on another website cannot do anything, even with the cookie.
    r = server.post("/api/do/shift_set", json={"person": world.people["hand"], "on": True}, headers=cookie)
    assert r.status_code == 403
    r = get("/api/me", headers=cookie)
    assert r.headers["content-security-policy"].startswith("default-src 'self'")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert server.post("/api/ask", content=b"x", headers={**cookie, "X-From": "wi", "Content-Length": "99999999"}).status_code == 413


def test_the_door_to_the_internet_leads_only_to_whatsapp(world, tmp_path):
    with web(world, tmp_path, outside_port=8080, wa_verify_token="hello-1") as client:
        assert client.get("/api/door").status_code == 404
        assert client.get("/").status_code == 404
        r = client.get("/api/whatsapp?hub.mode=subscribe&hub.verify_token=hello-1&hub.challenge=42")
        assert (r.status_code, r.text) == (200, "42")
        assert client.get("/api/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42").status_code == 403
        assert client.post("/api/whatsapp", content=b"{}").status_code == 403
    with web(world, tmp_path) as client:
        assert client.get("/api/door", headers={"Tailscale-Funnel-Request": "?1"}).status_code == 404


def test_the_app_itself_is_served(world, tmp_path):
    (tmp_path / "web" / "assets").mkdir(parents=True)
    (tmp_path / "web" / "index.html").write_text("<!doctype html><title>x</title>")
    (tmp_path / "web" / "assets" / "app-1.js").write_text("1")
    (tmp_path / "secret.txt").write_text("no")
    with web(world, tmp_path) as client:
        for path in ("/", "/stock", "/bills/77?check"):
            r = client.get(path)
            assert r.status_code == 200 and r.text.startswith("<!doctype"), path
            assert r.headers["cache-control"] == "no-cache"
        assert "immutable" in client.get("/assets/app-1.js").headers["cache-control"]
        assert client.get("/assets/gone.js").status_code == 404
        assert client.get("/api/nothing").json()["error"]["code"] == "WI003"
        for path in ("/..%2fsecret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt"):
            assert client.get(path).text != "no"


def test_something_broken_says_so_politely(owner, monkeypatch):
    from wi.api import goods

    monkeypatch.setattr(goods.reports, "stock", lambda *_a, **_k: 1 / 0)
    assert owner.get("/api/stock", 500) == {"code": "broken", "message": "Something went wrong here. Please try again.", "detail": {}}
