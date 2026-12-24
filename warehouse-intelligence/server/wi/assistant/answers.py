"""One function for each kind of question. Each counts its answer from the records at that moment.

If the records do not know something, the answer says so. Nothing here can change anything."""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any

from ..core import proof, reports, search
from ..core.clock import day_span, local, today
from ..core.tell import bill_reasons, cases
from ..core.when import Span
from ..core.wording import cartons, clock_text, fill, people, pieces, rupees, span_text, word
from ..db import Database, Row, Tx
from .say import EXAMPLES, SAY
from .understand import Ask

Db = Database | Tx


@dataclass
class Line:
    text: str
    link: str | None = None
    tone: str = ""  # good, warn, bad


@dataclass
class Answer:
    intent: str
    title: str
    lines: list[Line] = field(default_factory=list)
    link: str | None = None
    proof: list[Row] = field(default_factory=list)
    examples: list[str] = field(default_factory=list)
    lang: str = "en"

    def plain(self, most: int = 10) -> list[str]:
        """As text, for WhatsApp and for reading aloud."""
        out = [f"*{self.title}*" if self.lines or self.examples else self.title, *(f"• {x.text}" for x in self.lines[:most])]
        if len(self.lines) > most:
            out.append(say("more", self.lang, n=len(self.lines) - most))
        return out + [f"“{e}”" for e in self.examples]

    def view(self) -> Row:
        return {"intent": self.intent, "title": self.title, "lines": [{"text": x.text, "link": x.link, "tone": x.tone} for x in self.lines], "link": self.link, "proof": self.proof, "examples": self.examples}


@dataclass(frozen=True)
class Context:
    db: Db
    site: Row
    lang: str
    can: frozenset[str]
    now: dt.datetime
    ask: Ask

    def say(self, key: str, **values: Any) -> str:
        return say(key, self.lang, **values)

    def cartons(self, n: int) -> str:
        return cartons(n, self.lang)

    def pieces(self, n: int) -> str:
        return pieces(n, self.lang)

    def clock(self, at: dt.datetime) -> str:
        return clock_text(at, self.site["timezone"])

    def span(self, days: int = 1) -> Span:
        """The time that was asked for, or the last days."""
        if self.ask.span:
            return self.ask.span
        here = today(self.site, self.now)
        return Span(day_span(here - dt.timedelta(days=days - 1), self.site)[0], day_span(here, self.site)[1], "day" if days == 1 else "days")

    def when(self, s: Span) -> str:
        if s.kind == "moment":
            return span_text(s.a, s.b, self.site["timezone"])
        first, last, here = local(s.a, self.site).date(), (local(s.b, self.site) - dt.timedelta(seconds=1)).date(), today(self.site, self.now)
        if s.b - s.a < dt.timedelta(hours=23):
            return span_text(s.a, s.b, self.site["timezone"])
        if first == last:
            return self.say("today") if first == here else self.say("yesterday") if first == here - dt.timedelta(days=1) else f"{first:%d/%m/%Y}"
        if last == here:
            return self.say("last_days", n=(last - first).days + 1)
        return self.say("from_to", a=f"{first:%d/%m/%Y}", b=f"{last:%d/%m/%Y}")

    def answer(self, title: str, lines: Sequence[Line] = (), link: str | None = None, **more: Any) -> Answer:
        return Answer(self.ask.intent, title, list(lines), link, lang=self.lang, **more)


def say(key: str, lang: str, **values: Any) -> str:
    return fill(SAY[key], lang, values)


def example(key: str, lang: str) -> str:
    return EXAMPLES[key][1 if lang == "ur" else 0]


def _bulk(r: Row) -> int:
    return r["bulk_cartons"] + r["labelled_cartons"]


def _full(r: Row) -> str:
    return r["name"] + (f" {r['brand']}" if r["brand"] else "")


# --- stock ----------------------------------------------------------------------------------------------


def stock_of(c: Context) -> Answer:
    wanted = [h.id for h in c.ask.of("product")]
    rows = reports.stock(c.db, "s.product_id = any(%s::uuid[])", (wanted,))
    if len(rows) != 1:
        rows.sort(key=lambda r: -r["pieces"])
        return c.answer(c.say("stock_many", n=len(rows), asked=_asked(c), pieces=c.pieces(sum(r["pieces"] for r in rows))),
                        [Line(c.say("product_line", product=_full(r), pieces=c.pieces(r["pieces"]), cartons=c.cartons(_bulk(r))), f"/stock/{r['product_id']}", "warn" if r["low"] else "") for r in rows], "/stock")
    r = rows[0]
    link = f"/stock/{r['product_id']}"
    if r["pieces"] == 0:
        return c.answer(c.say("stock_none", product=_full(r)), [Line(c.say("damaged", pieces=c.pieces(r["damaged_pieces"])))] if r["damaged_pieces"] else [], link)
    lines = []
    if r["bulk_cartons"]:
        lines.append(Line(c.say("in_bulk", cartons=c.cartons(r["bulk_cartons"]))))
    if r["labelled_cartons"]:
        lines.append(Line(c.say("labelled", cartons=c.cartons(r["labelled_cartons"])), f"{link}#cartons"))
    if r["open_cartons"]:
        lines.append(Line(c.say("opened_left", cartons=c.cartons(r["open_cartons"]), pieces=c.pieces(r["open_pieces"]))))
    if r["loose_pieces"]:
        lines.append(Line(c.say("loose", pieces=c.pieces(r["loose_pieces"]))))
    if r["damaged_pieces"]:
        lines.append(Line(c.say("damaged", pieces=c.pieces(r["damaged_pieces"]))))
    if r["low"]:
        lines.append(Line(c.say("below_limit", pieces=c.pieces(r["low_stock_pieces"])), None, "warn"))
    if r["days_left"] is not None:
        lines.append(Line(c.say("days_left", days=r["days_left"]), None, "warn" if r["days_left"] <= 7 else ""))
    if r["value_paisa"] and "finance.view" in c.can:
        lines.append(Line(c.say("worth", value=rupees(r["value_paisa"]))))
    return c.answer(c.say("stock_of", product=_full(r), pieces=c.pieces(r["pieces"])), lines, link)


def _asked(c: Context) -> str:
    """The word that fits several products: what their names have in common."""
    names = [set(search.words(h.name)) for h in c.ask.of("product")]
    common = set.intersection(*names) if names else set()
    asked = [w for w in search.words(c.ask.text) if w in common or any(search.alike(w, n) for n in common)]
    return " ".join(asked) or c.ask.text


def stock(c: Context) -> Answer:
    rows = [r for r in reports.stock(c.db) if r["pieces"]]
    if not rows:
        return c.answer(c.say("empty_stock"), link="/stock")
    rows.sort(key=lambda r: -(r["value_paisa"] or 0) if "finance.view" in c.can else -r["pieces"])
    lines = [Line(c.say("product_line", product=_full(r), pieces=c.pieces(r["pieces"]), cartons=c.cartons(_bulk(r))), f"/stock/{r['product_id']}", "warn" if r["low"] else "") for r in rows]
    if "finance.view" in c.can and any(r["value_paisa"] for r in rows):
        lines.insert(0, Line(c.say("worth", value=rupees(sum(r["value_paisa"] or 0 for r in rows)))))
    return c.answer(c.say("all_stock", pieces=c.pieces(sum(r["pieces"] for r in rows)), n=len(rows)), lines, "/stock")


def low_stock(c: Context) -> Answer:
    rows = reports.low_stock(c.db)
    if not rows:
        hint = c.db.value("select not exists (select 1 from wi.product where low_stock_pieces is not null and active)")
        return c.answer(c.say("low_none"), [Line(c.say("low_hint"), "/stock")] if hint else [], "/stock")
    return c.answer(c.say("low", n=len(rows)), [
        Line(c.say("low_line" if r["days_left"] is None else "low_line_days", product=_full(r), pieces=c.pieces(r["pieces"]), days=r["days_left"]), f"/stock/{r['product_id']}", "bad" if r["pieces"] == 0 else "warn") for r in rows], "/stock?low")


def place_of(c: Context) -> Answer:
    h = c.ask.of("product")[0]
    places = c.db.all("""select coalesce(place_name, '') as place, count(*)::int as n from wi.carton_now where product_id = %s and state in ('sealed', 'open') and place_name is not null group by 1 order by 2 desc""", (h.id,))
    home = c.db.value("select z.name from wi.product p join wi.zone z on z.id = p.home_zone_id where p.id = %s", (h.id,))
    lines = [Line(c.say("place_line", place=p["place"], cartons=c.cartons(p["n"]))) for p in places]
    if home:
        lines.append(Line(c.say("home", place=home)))
    title = c.say("place_none", product=h.name) if not lines else c.say("place_one", product=h.name, place=places[0]["place"] if places else home) if len(places) <= 1 else c.say("place_of", product=h.name, n=len(places))
    return c.answer(title, lines if len(lines) > 1 or places else [], f"/stock/{h.id}")


def place(c: Context) -> Answer:
    z = c.ask.of("zone")[0]
    rows = c.db.all("""select product_id, product_name || coalesce(' ' || brand, '') as name, count(*)::int as n, sum(pieces)::int as pieces from wi.carton_now
                        where place_id = %s and state in ('sealed', 'open') group by 1, 2 order by 3 desc""", (z.id,))
    if not rows:
        return c.answer(c.say("in_place_none", place=z.name), link="/map")
    return c.answer(c.say("in_place", place=z.name, cartons=c.cartons(sum(r["n"] for r in rows))),
                    [Line(c.say("product_line", product=r["name"], pieces=c.pieces(r["pieces"]), cartons=c.cartons(r["n"])), f"/stock/{r['product_id']}") for r in rows], "/map")


def carton(c: Context) -> Answer:
    s = search.carton_story(c.db, c.ask.of("carton")[0].id, c.lang)
    assert s
    name = s["product_name"] + (f" {s['brand']}" if s["brand"] else "")
    state = "opened" if s["state"] == "open" else s["state"]
    lines = [Line(c.say("carton_inside", pieces=c.pieces(s["pieces"])))] if s["state"] in ("sealed", "open") else []
    if s["dispatch"] and s["state"] == "dispatched":
        d = s["dispatch"]
        lines.append(Line(c.say("carton_went", code=d["code"], customer=d["customer"] or "–", when=c.clock(d["closed_at"]) if d["closed_at"] else "–"), f"/out/{d['id']}"))
    elif s["place_name"]:
        lines.append(Line(c.say("carton_at", place=s["place_name"], when=c.clock(s["place_at"])) if s["place_from"] == "person" else c.say("carton_seen", place=s["place_name"], camera=s["seen_by"] or "–", when=c.clock(s["place_at"]))))
    if s["receiving"]:
        lines.append(Line(c.say("carton_from", code=s["receiving"], supplier=s["supplier"] or "–", bill=s["invoice"] or "–"), f"/in/{s['receiving_id']}"))
    lines += [Line(f"{c.clock(e['at'])}: {e['text']}") for e in s["story"][-6:]]
    files = [p for e in reversed(s["story"]) for p in _files(e)]
    return c.answer(c.say("carton", code=s["code"], product=name, state=c.say(f"s_{state}")), lines, f"/carton/{s['code']}", proof=_first(files, 3))


# --- in and out --------------------------------------------------------------------------------------------


def arrived(c: Context) -> Answer:
    s = c.span()
    if products := c.ask.of("product"):
        return _flow(c, products, s)
    suppliers = {h.id for h in c.ask.of("supplier")}
    rows = [d for d in reports.deliveries(c.db, s.a, s.b) if not suppliers or str(d["supplier_id"]) in suppliers]
    lines = []
    for d in rows:
        key = "delivery_line_short" if d["differences"] and d["state"] in ("counted", "verified") else "delivery_line"
        lines.append(Line(c.say(key, code=d["code"], supplier=d["supplier"] or "–", cartons=c.cartons(d["cartons"]), state=c.say(f"s_{d['state']}")), f"/in/{d['id']}", "warn" if key.endswith("short") or d["state"] == "counted" else ""))
        lines += [Line(c.say("product_line", product=x["name"], pieces=c.pieces(x["pieces"]), cartons=c.cartons(x["cartons"])), f"/in/{d['id']}") for x in _products_of(c.db, "receiving", d["id"])[:6]]
    _add_gate(c, s, lines, "in")
    title = c.say("arrived", when=c.when(s), cartons=c.cartons(sum(d["cartons"] for d in rows)), n=len(rows)) if rows else c.say("arrived_none", when=c.when(s))
    return c.answer(title, lines, "/in", proof=_proof_of(c, "receiving", [d["id"] for d in rows]))


def sent(c: Context) -> Answer:
    s = c.span(30 if c.ask.of("customer") and not c.ask.span else 1)
    if products := c.ask.of("product"):
        return _flow(c, products, s)
    customers = {h.id for h in c.ask.of("customer")}
    rows = [d for d in reports.dispatches(c.db, s.a, s.b) if not customers or str(d["customer_id"]) in customers]
    lines = []
    for d in rows:
        lines.append(Line(c.say("dispatch_line", code=d["code"], customer=d["customer"] or "–", cartons=c.cartons(d["cartons"]), state=c.say(f"s_{d['state']}")), f"/out/{d['id']}", "warn" if d["state"] == "draft" else ""))
        lines += [Line(c.say("product_line", product=x["name"], pieces=c.pieces(x["pieces"]), cartons=c.cartons(x["cartons"])), f"/out/{d['id']}") for x in _products_of(c.db, "dispatch", d["id"])[:6]]
    unknown = c.db.value("""select coalesce(sum(cartons), 0)::int from wi.movement where direction = 'out' and match_state = 'unmatched' and verdict in ('yes', 'auto_yes') and started_at >= %s and started_at < %s""", (s.a, s.b)) if "evidence.view" in c.can else 0
    if unknown:
        lines.append(Line(c.say("gate_out_unknown", cartons=c.cartons(unknown)), "/check", "bad"))
    _add_gate(c, s, lines, "out")
    gone = [d for d in rows if d["state"] == "closed"]
    title = c.say("sent", when=c.when(s), cartons=c.cartons(sum(d["cartons"] for d in gone)), n=len(gone)) if gone else c.say("sent_none", when=c.when(s))
    return c.answer(title, lines, "/out", proof=_proof_of(c, "dispatch", [d["id"] for d in rows]))


def _products_of(db: Db, kind: str, key: Any) -> list[Row]:
    if kind == "receiving":
        return db.all("""select p.name || coalesce(' ' || p.brand, '') as name, sum(l.cartons)::int as cartons, sum(l.cartons * l.pack_size + l.loose_pieces)::int as pieces from wi.receiving_line l
                           join wi.product p on p.id = l.product_id where l.receiving_id = %s group by p.id order by 3 desc""", (key,))
    return db.all("""select p.name || coalesce(' ' || p.brand, '') as name, (count(distinct l.carton_id) + coalesce(sum(l.pieces / nullif(l.pack_size, 0)) filter (where l.account = 'bulk'), 0))::int as cartons, sum(l.pieces)::int as pieces
                       from wi.dispatch_load l join wi.product p on p.id = l.product_id where l.dispatch_id = %s and l.undone_at is null group by p.id order by 3 desc""", (key,))


def _flow(c: Context, products: Sequence[search.Hit], s: Span) -> Answer:
    rows = c.db.all("""select e.product_id::text as id, coalesce(sum(e.pieces) filter (where e.pieces > 0), 0)::int as came, coalesce(-sum(e.pieces) filter (where e.pieces < 0), 0)::int as went from wi.ledger_entry e
                         join wi.ledger_tx t on t.id = e.tx_id where t.kind in ('receive', 'dispatch', 'return_in', 'return_out', 'opening') and e.account in ('bulk', 'carton', 'loose')
                          and e.product_id = any(%s::uuid[]) and t.at >= %s and t.at < %s group by 1""", ([h.id for h in products], s.a, s.b))
    by = {r["id"]: r for r in rows}
    told = [Line(c.say("product_flow", product=h.name, when=c.when(s), **{"in": c.pieces(by[h.id]["came"] if h.id in by else 0), "out": c.pieces(by[h.id]["went"] if h.id in by else 0)}), f"/stock/{h.id}") for h in products if h.id in by or len(products) == 1]
    return c.answer(told[0].text, told[1:], f"/stock/{products[0].id}") if told else c.answer(c.say("happened_none", when=c.when(s)), link="/stock")


def _add_gate(c: Context, s: Span, lines: list[Line], way: str) -> None:
    """What the gate cameras saw in the same time, so nobody has to believe the records alone."""
    if "evidence.view" not in c.can or not c.db.value("select exists (select 1 from wi.camera where is_gate and enabled)"):
        return
    seen = c.db.one("""select coalesce(sum(cartons) filter (where direction = 'in'), 0)::int as came, coalesce(sum(cartons) filter (where direction = 'out'), 0)::int as went from wi.movement
                        where verdict in ('yes', 'auto_yes') and started_at >= %s and started_at < %s""", (s.a, s.b))
    if seen and seen["came" if way == "in" else "went"]:
        lines.append(Line(c.say("gate_seen", **{"in": c.cartons(seen["came"]), "out": c.cartons(seen["went"])})))
    for b in reports.blind(c.db, s.a, min(s.b, c.now)):
        if b["is_gate"] and b["minutes"] >= 3:
            lines.append(Line(c.say("not_watched", camera=b["name"], n=b["minutes"]), "/cameras", "warn"))


def delivery(c: Context) -> Answer:
    d = _one_of(c, "receiving")
    return c.answer(c.say("delivery_line_short" if d["differences"] and d["state"] in ("counted", "verified") else "delivery_line", code=d["code"], supplier=d["supplier"] or "–", cartons=c.cartons(d["cartons"]), state=c.say(f"s_{d['state']}")),
                    [Line(c.say("product_line", product=x["name"], pieces=c.pieces(x["pieces"]), cartons=c.cartons(x["cartons"]))) for x in _products_of(c.db, "receiving", d["id"])], f"/in/{d['id']}", proof=_proof_of(c, "receiving", [d["id"]]))


def dispatch(c: Context) -> Answer:
    d = _one_of(c, "dispatch")
    return c.answer(c.say("dispatch_line", code=d["code"], customer=d["customer"] or "–", cartons=c.cartons(d["cartons"]), state=c.say(f"s_{d['state']}")),
                    [Line(c.say("product_line", product=x["name"], pieces=c.pieces(x["pieces"]), cartons=c.cartons(x["cartons"]))) for x in _products_of(c.db, "dispatch", d["id"])], f"/out/{d['id']}", proof=_proof_of(c, "dispatch", [d["id"]]))


def _one_of(c: Context, kind: str) -> Row:
    key = c.ask.of(kind)[0].id
    far = (dt.datetime(2000, 1, 1, tzinfo=dt.UTC), dt.datetime(2200, 1, 1, tzinfo=dt.UTC))
    rows = [r for r in (reports.deliveries if kind == "receiving" else reports.dispatches)(c.db, *far) if str(r["id"]) == key]
    if rows:
        return rows[0]
    other = "supplier" if kind == "receiving" else "customer"
    row = c.db.one(f"select r.id, r.code, r.state::text as state, o.name as {other}, 0 as cartons, 0 as differences from wi.{kind} r left join wi.{other} o on o.id = r.{other}_id where r.id = %s", (key,))
    assert row
    return row


# --- bills --------------------------------------------------------------------------------------------------


def bill_differences(c: Context) -> Answer:
    wanted = {h.id for h in c.ask.of("supplier")}
    where, params = "i.status = 'difference'", []
    if c.ask.span:
        where += " and i.created_at >= %s and i.created_at < %s"
        params = [c.ask.span.a, c.ask.span.b]
    rows = [b for b in reports.bills(c.db, where, params) if not wanted or str(b["supplier_id"]) in wanted]
    lines = [Line(c.say("difference_line", bill=b["number"] or b["code"], supplier=b["supplier"] or "–", what="; ".join(x[0] for x in d), value=rupees(abs(sum(x[1] for x in d)))), f"/bills/{b['id']}", "warn") for b in rows if (d := _missing(c, b["id"]))]
    for state, key in (("waiting_for_goods", "waiting_goods"), ("check", "to_check")):
        if n := c.db.value("select count(*) from wi.invoice_status where status = %s", (state,)):
            lines.append(Line(c.say(key, n=n), f"/bills?{state}"))
    return c.answer(c.say("differences", n=len(rows)) if rows else c.say("differences_none"), lines, "/bills")


def _missing(c: Context, invoice: Any) -> list[tuple[str, int]]:
    rows = c.db.all("""select p.name || coalesce(' ' || p.brand, '') as name, x.difference, x.difference_paisa from wi.invoice_compare(%s) x join wi.product p on p.id = x.product_id where x.difference <> 0 order by abs(x.difference_paisa) desc""", (invoice,))
    return [(word("short" if r["difference"] < 0 else "extra", c.lang, product=r["name"], n=c.pieces(abs(r["difference"]))), r["difference_paisa"] or 0) for r in rows]


def bills(c: Context) -> Answer:
    s = c.span(7)
    rows = reports.bills(c.db, "i.created_at >= %s and i.created_at < %s and i.status <> 'cancelled'", (s.a, s.b))
    if not c.ask.span:
        # "Which bills are pending?" is not about a week: the open ones always come first.
        seen = {b["id"] for b in rows}
        rows = [b for b in reports.bills(c.db, "i.status = 'check'", ()) if b["id"] not in seen] + rows
    order = {"check": 0, "difference": 1, "waiting_for_goods": 2}
    rows.sort(key=lambda b: order.get(b["status"], 3))
    lines = [Line(c.say("bill_line", bill=b["number"] or b["code"], supplier=b["supplier"] or word("unknown_supplier", c.lang), total=rupees(b["total_paisa"]), state=c.say(f"s_{b['status']}")), f"/bills/{b['id']}", "warn" if b["status"] in ("check", "difference") else "") for b in rows]
    return c.answer(c.say("bills", when=c.when(s), n=len(rows), total=rupees(sum(b["total_paisa"] or 0 for b in rows))) if rows else c.say("bills_none", when=c.when(s)), lines, "/bills")


def bill(c: Context) -> Answer:
    title, *lines = bill_lines(c.db, c.ask.of("invoice")[0].id, c.lang)
    return c.answer(title, [Line(x) for x in lines], f"/bills/{c.ask.of('invoice')[0].id}")


def bill_lines(db: Db, invoice: Any, lang: str) -> list[str]:
    """A bill in a few lines. Also sent back by WhatsApp to the person who forwarded it."""
    b = db.one("select * from wi.invoice_status where id = %s", (invoice,))
    if b is None:
        return []
    out = [say("bill_read" if b["state"] == "check" else "bill", lang, bill=b["number"] or b["code"], supplier=b["supplier_name"] or word("unknown_supplier", lang), total=rupees(b["total_paisa"]))]
    lines = db.all("select l.*, p.name || coalesce(' ' || p.brand, '') as product from wi.invoice_line l left join wi.product p on p.id = l.product_id where l.invoice_id = %s order by l.pos", (invoice,))
    for x in lines[:8]:
        quantity = cartons(x["cartons"], lang) if x["cartons"] else pieces(x["pieces"], lang)
        out.append(say("bill_item", lang, product=x["product"] or x["description"], quantity=quantity, amount=rupees(x["amount_paisa"])))
    if len(lines) > 8:
        out.append(say("more", lang, n=len(lines) - 8))
    if b["state"] == "check":
        reasons = [k for k in b["checks"] if not k["ok"]]
        out += [say("bill_new_name", lang, text=x["description"]) for x in lines if x["product_id"] is None][:4]
        out.append(say("bill_reasons", lang, reasons=bill_reasons(reasons, lang)) if reasons else say("bill_fine", lang))
    else:
        seen = db.one("select coalesce(sum(invoiced_pieces), 0)::int as want, coalesce(sum(received_pieces), 0)::int as got from wi.invoice_compare(%s)", (invoice,))
        assert seen
        out += [say("bill_goods", lang, got=pieces(seen["got"], lang), want=pieces(seen["want"], lang)), say("bill_paid", lang, paid=rupees(b["paid_paisa"]))]
    return out


# --- what does not fit ------------------------------------------------------------------------------------------


def unverified(c: Context) -> Answer:
    days = 7
    s = c.span(days)
    found = cases(c.db, "k.state = 'open' and k.kind in ('out_without_dispatch', 'in_without_delivery', 'opening_without_record', 'carton_seen_after_dispatch') and k.opened_at >= %s and k.opened_at < %s + interval '1 day'", (s.a, s.b), c.lang, c.site["timezone"], 40)
    n = c.db.value("select count(*) from wi.movement where match_state = 'unmatched' and verdict not in ('no', 'auto_no') and started_at >= %s and started_at < %s", (s.a, s.b))
    waiting = c.db.value("""select count(*) from wi.question where kind = 'is_movement' and answer is null and withdrawn_at is null and expires_at > now()""")
    lines = [Line(k["text"], f"/check/{k['id']}", "bad" if k["weight"] >= 5 else "warn") for k in found]
    if waiting:
        lines.append(Line(c.say("unanswered", n=waiting), "/review"))
    return c.answer(c.say("unverified", n=n) if n else c.say("unverified_none", days=days), lines, "/check", proof=_first([{**p, "at": p["from"]} for k in found for p in k["proof"]], 3))


def open_cases(c: Context) -> Answer:
    where, params = "k.state = 'open'", []
    if c.ask.span:
        where, params = "k.opened_at >= %s and k.opened_at < %s", [c.ask.span.a, c.ask.span.b]
    found = cases(c.db, where, params, c.lang, c.site["timezone"], 60)
    if "case.resolve" not in c.can:
        found = [k for k in found if k["kind"].startswith("invoice_")]
    return c.answer(c.say("cases", n=len(found)) if found else c.say("cases_none"), [Line(f"{k['title']}. {k['text']}", f"/bills/{k['subject']['id']}" if k["kind"].startswith("invoice_") else f"/check/{k['id']}", "bad" if k["weight"] >= 5 else "warn") for k in found], "/check",
                    proof=_first([{**p, "at": p["from"]} for k in found for p in k["proof"]], 3))


def questions(c: Context) -> Answer:
    n = c.db.value("select count(*) from wi.question where answer is null and withdrawn_at is null and expires_at > now()")
    return c.answer(c.say("questions", n=n) if n else c.say("questions_none"), link="/review")


# --- money -----------------------------------------------------------------------------------------------------------


def supplier(c: Context) -> Answer:
    h = c.ask.of("supplier")[0]
    a = c.db.one("select * from wi.supplier_account where supplier_id = %s", (h.id,))
    assert a
    owed = a["owed_paisa"]
    title = c.say("supplier" if owed > 0 else "supplier_ahead" if owed < 0 else "supplier_even", supplier=h.name, owed=rupees(abs(owed)))
    lines = [Line(c.say("billed_paid", billed=rupees(a["billed_paisa"]), paid=rupees(a["paid_paisa"])))]
    if a["claim_paisa"]:
        lines.append(Line(c.say("claim", claim=rupees(a["claim_paisa"])), None, "warn"))
    lines += [Line(c.say("bill_line", bill=b["number"] or b["code"], supplier=f"{b['invoice_date']:%d/%m/%Y}" if b["invoice_date"] else "–", total=rupees(b["total_paisa"]), state=c.say(f"s_{b['status']}")), f"/bills/{b['id']}") for b in reports.bills(c.db, "i.supplier_id = %s and i.status <> 'cancelled'", (h.id,), 5)]
    return c.answer(title, lines, f"/suppliers/{h.id}")


def suppliers(c: Context) -> Answer:
    rows = c.db.all("select * from wi.supplier_account where owed_paisa > 0 order by owed_paisa desc")
    if not rows:
        return c.answer(c.say("suppliers_none"), link="/suppliers")
    return c.answer(c.say("suppliers", owed=rupees(sum(r["owed_paisa"] for r in rows)), n=len(rows)), [Line(c.say("supplier", supplier=r["name"], owed=rupees(r["owed_paisa"])), f"/suppliers/{r['supplier_id']}") for r in rows], "/suppliers")


def money(c: Context) -> Answer:
    have = reports.stock_at(c.db, c.now)
    here = today(c.site, c.now)
    s = c.ask.span or Span(day_span(here.replace(day=1), c.site)[0], day_span(here, c.site)[1], "days")
    m = reports.money(c.db, local(s.a, c.site).date(), (local(s.b, c.site) - dt.timedelta(seconds=1)).date(), c.site)
    lines = [Line(c.say("money_bought", when=c.when(s), billed=rupees(m["billed_paisa"]), paid=rupees(m["paid_paisa"])), "/reports/money")]
    if have["without_price"]:
        lines.append(Line(c.say("without_price", n=have["without_price"]), "/stock", "warn"))
    if m["owed_paisa"] > 0:
        lines.append(Line(c.say("suppliers", owed=rupees(m["owed_paisa"]), n=sum(1 for x in m["suppliers"] if x["owed_paisa"] > 0)), "/suppliers"))
    return c.answer(c.say("worth", value=rupees(have["value_paisa"])), lines, "/reports/money")


def price(c: Context) -> Answer:
    found = c.ask.of("product")
    if not found:
        return c.answer(c.say("price_which"), link="/stock")
    lines = []
    for h in found[:12]:
        rows = c.db.all("""select wi.line_piece_cost(l) as cost, coalesce(i.invoice_date, i.created_at::date) as day, s.name as supplier, i.id from wi.invoice_line l join wi.invoice i on i.id = l.invoice_id and i.state = 'confirmed'
                             left join wi.supplier s on s.id = i.supplier_id where l.product_id = %s and wi.line_piece_cost(l) is not null order by 2 desc, i.created_at desc limit 5""", (h.id,))
        if len(found) > 1:
            lines.append(Line(c.say("price", product=h.name, price=rupees(rows[0]["cost"])) if rows else c.say("price_none", product=h.name), f"/stock/{h.id}"))
            continue
        if not rows:
            return c.answer(c.say("price_none", product=h.name), link=f"/stock/{h.id}")
        return c.answer(c.say("price", product=h.name, price=rupees(rows[0]["cost"])), [Line(c.say("price_line", when=f"{r['day']:%d/%m/%Y}", supplier=r["supplier"] or "–", price=rupees(r["cost"])), f"/bills/{r['id']}") for r in rows], f"/stock/{h.id}")
    return c.answer(lines[0].text, lines[1:], "/stock")


# --- people and cameras -------------------------------------------------------------------------------------------------


def who(c: Context) -> Answer:
    s = c.span()
    rows = reports.people(c.db, s.a, s.b)
    if chosen := {h.id for h in c.ask.of("person")}:
        r = next((x for x in rows if str(x["id"]) in chosen), None)
        h = c.ask.of("person")[0]
        told = search.timeline(c.db, [("person", h.id)], s, c.lang, c.site, 30)
        lines = [Line(c.say("hours", h=r["minutes"] // 60, m=r["minutes"] % 60))] if r and r["minutes"] else []
        lines += [Line(f"{c.clock(e['at'])}: {e['text']}", _link(e)) for e in told]
        return c.answer(c.say("person", person=h.name, when=c.when(s), n=r["records"] if r else 0), lines, f"/people/{h.id}")
    rows = [r for r in rows if r["records"] or r["minutes"]]
    lines = [Line(c.say("person_line", person=r["name"], n=r["records"], hours=c.say("hours", h=r["minutes"] // 60, m=r["minutes"] % 60)) if r["minutes"] else c.say("person_line_plain", person=r["name"], n=r["records"]), f"/people/{r['id']}") for r in rows]
    return c.answer(c.say("people", when=c.when(s), n=len(rows)) if rows else c.say("people_none", when=c.when(s)), lines, "/people")


def presence(c: Context) -> Answer:
    s = c.span()
    night = "night" in c.ask.groups and not (c.ask.span and c.ask.span.kind == "moment")
    rows = c.db.all(f"""select p.zone_id, coalesce(z.name, k.name) as place, min(p.from_at) as a, max(p.to_at) as b, max(p.people)::int as people, max(p.case_id::text) as case_id from wi.presence p left join wi.zone z on z.id = p.zone_id
                          join wi.camera k on k.id = p.camera_id where p.to_at >= %s and p.from_at < %s {'and p.after_hours' if night else ''} group by 1, 2, date_trunc('hour', p.from_at) order by 3 desc limit 30""", (s.a, s.b))
    lines = [Line(c.say("presence_line", place=r["place"], time=span_text(r["a"], r["b"], c.site["timezone"]), people=people(r["people"], c.lang)), f"/check/{r['case_id']}" if r["case_id"] else None, "warn" if r["case_id"] else "") for r in rows]
    lines += [Line(c.say("not_watched", camera=b["name"], n=b["minutes"]), "/cameras", "warn") for b in reports.blind(c.db, s.a, min(s.b, c.now)) if b["minutes"] >= 3]
    files = [p for r in rows if r["case_id"] for p in proof.of(c.db, "case", r["case_id"])]
    return c.answer(c.say("presence", when=c.when(s), n=len({r["place"] for r in rows})) if rows else c.say("presence_none", when=c.when(s)), lines, "/check", proof=_first(files, 3))


def cameras(c: Context) -> Answer:
    rows = c.db.all("select c.id, c.name, coalesce(h.status::text, 'offline') as status, h.since from wi.camera c left join wi.camera_health h on h.camera_id = c.id where c.enabled order by c.name")
    if not rows:
        return c.answer(c.say("cameras_none"), link="/cameras")
    good = [r for r in rows if r["status"] == "ok"]
    lines = [Line(c.say("camera_line", camera=r["name"], status=word(r["status"], c.lang), when=c.clock(r["since"]) if r["since"] else "–"), f"/cameras/{r['id']}", "bad") for r in rows if r["status"] != "ok"]
    return c.answer(c.say("cameras", ok=len(good), n=len(rows)), lines, "/cameras")


# --- what happened, and the proof ------------------------------------------------------------------------------------------


def happened(c: Context) -> Answer:
    s = c.span()
    things = [(h.type, h.id) for h in c.ask.things]
    if things or s.kind == "moment" or s.b - s.a < dt.timedelta(hours=23):
        if things and not c.ask.span:
            s = c.span(30)
        told = search.timeline(c.db, things, s, c.lang, c.site, 40)
        return c.answer(c.say("happened", when=c.when(s), n=len(told)) if told else c.say("happened_none", when=c.when(s)), [Line(f"{c.clock(e['at'])}: {e['text']}", _link(e)) for e in told], "/search", proof=_first([p for e in told for p in _files(e)], 3))
    first, last = local(s.a, c.site).date(), min((local(s.b, c.site) - dt.timedelta(seconds=1)).date(), today(c.site, c.now))
    if first == last:
        r = reports.day(c.db, first, c.lang, c.site)
        lines = [Line(x) for x in reports.day_text(r, c.lang, "finance.view" in c.can)]
        lines += [Line(f"{k['title']}. {k['text']}", f"/check/{k['id']}", "bad" if k["weight"] >= 5 else "warn") for k in r["cases"]["list"][:5]]
        return c.answer(c.when(s), lines, f"/reports/{first.isoformat()}")
    rows = reports.flow_by_day(c.db, first, last, c.site)
    return c.answer(c.when(s), [Line(c.say("days_line", day=f"{r['day']:%d/%m/%Y}", **{"in": c.pieces(r["pieces_in"]), "out": c.pieces(r["pieces_out"])}), f"/reports/{r['day'].isoformat()}") for r in reversed(rows)], "/reports")


def evidence(c: Context) -> Answer:
    things = [(h.type, h.id) for h in c.ask.things]
    if not things and not c.ask.span:
        # "Show me the video": of what does not fit, that is what people mean first.
        found = cases(c.db, "k.state = 'open'", (), c.lang, c.site["timezone"], 5)
        files = [{**p, "at": p["from"]} for k in found for p in k["proof"]]
        if files:
            return c.answer(c.say("proof", n=len(files)), [Line(k["text"], f"/check/{k['id']}") for k in found if k["proof"]], "/check", proof=_first(files, 3))
        return c.answer(c.say("proof_ask"), link="/search")
    told = search.timeline(c.db, things, c.ask.span, c.lang, c.site, 60)
    shown = [e for e in told if _files(e)]
    files = _first([p for e in shown for p in _files(e)], 6)
    link = "/search"
    if not files:
        lines = [Line(f"{c.clock(e['at'])}: {e['text']}", _link(e)) for e in told[:6]]
        if c.ask.span and c.ask.span.kind == "moment" and c.ask.span.a < c.now:
            lines.append(Line(c.say("proof_recorder"), "/search"))
        return c.answer(c.say("proof_none"), lines, link)
    return c.answer(c.say("proof", n=len(files)), [Line(f"{c.clock(e['at'])}: {e['text']}", _link(e)) for e in shown], link, proof=files)


def opened(c: Context) -> Answer:
    s = c.span()
    things = [(h.type, h.id) for h in c.ask.of("product")]
    told = [e for e in search.timeline(c.db, things, s, c.lang, c.site, 200) if e.get("kind") in ("carton_opened", "cartons_opened", "pieces_taken")]
    where = "and (%s::uuid[] = '{}' or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = 'product' and l.id = any(%s::uuid[])))"
    ids = [h.id for h in c.ask.of("product")]
    n = c.db.one(f"""select (count(*) filter (where kind = 'carton_opened') + coalesce(sum((data->>'cartons')::int) filter (where kind = 'cartons_opened'), 0))::int as cartons,
                           coalesce(sum(abs((data->>'pieces')::int)) filter (where kind = 'pieces_taken'), 0)::int as pieces from wi.event e where at >= %s and at < %s and kind in ('carton_opened', 'cartons_opened', 'pieces_taken') {where}""", (s.a, s.b, ids, ids))
    assert n
    return c.answer(c.say("opened", when=c.when(s), cartons=c.cartons(n["cartons"]), pieces=c.pieces(n["pieces"])) if told else c.say("opened_none", when=c.when(s)), [Line(f"{c.clock(e['at'])}: {e['text']}", _link(e)) for e in told], "/search", proof=_first([p for e in told for p in _files(e)], 3))


def _files(e: Row) -> list[Row]:
    """Pictures and clips of one line of the timeline, in one shape."""
    if e["type"] == "movement":
        return [{"id": v[f"{k}_id"], "kind": kind, "state": v[k], "camera": v["camera"], "at": e["at"]} for v in e["views"][:2] for k, kind in (("clip", "clip"), ("snapshot", "snapshot")) if v[f"{k}_id"] and v[k] in ("ready", "wanted")][:2]
    return [{"id": p["id"], "kind": p["kind"], "state": p["state"], "camera": p["camera"], "at": p["from_at"]} for p in e.get("proof") or []]


def _first(files: Sequence[Row], n: int) -> list[Row]:
    """Finished ones first, each only once, a clip rather than a picture."""
    seen: dict[str, Row] = {}
    for p in files:
        if p["state"] in ("ready", "wanted"):
            seen.setdefault(str(p["id"]), {"id": str(p["id"]), "kind": p["kind"], "state": p["state"], "camera": p.get("camera"), "at": p.get("at")})
    return sorted(seen.values(), key=lambda p: (p["state"] != "ready", p["kind"] != "clip"))[:n]


def _proof_of(c: Context, kind: str, ids: Sequence[Any]) -> list[Row]:
    if "evidence.view" not in c.can:
        return []
    files = [{**p, "at": p["from_at"]} for i in ids[:4] for p in proof.of(c.db, kind, i)]
    files += [p for e in search.movements(c.db, [(kind, str(i)) for i in ids[:4]], None, c.lang, 6) for p in _files(e)] if ids else []
    return _first(files, 3)


def _link(e: Row) -> str | None:
    if e["type"] == "movement":
        return f"/movement/{e['id']}"
    to = {"carton": "/carton/", "receiving": "/in/", "dispatch": "/out/", "invoice": "/bills/", "case": "/check/", "product": "/stock/"}
    s = e.get("subject")
    return f"{to[s['type']]}{s['id']}" if s and s["type"] in to else None


# --- the rest -------------------------------------------------------------------------------------------------------------------


def counts(c: Context) -> Answer:
    rows = c.db.all("""select s.id, p.name || coalesce(' ' || p.brand, '') as product, s.account::text as account, k.code, s.pack_size from wi.stock_count s join wi.product p on p.id = s.product_id left join wi.carton k on k.id = s.carton_id
                        where s.state = 'asked' order by s.created_at""")
    what = {"carton": lambda r: r["code"], "bulk": lambda r: f"{c.cartons(2).split(' ', 1)[1]} × {r['pack_size']}", "loose": lambda r: c.pieces(2).split(" ", 1)[1]}
    return c.answer(c.say("counts", n=len(rows)) if rows else c.say("counts_none"), [Line(c.say("count_line", product=r["product"], what=what[r["account"]](r)), "/count") for r in rows], "/count")


def learning(c: Context) -> Answer:
    n = c.db.value("select count(*) from wi.label_fact where replaced_by is null")
    version = c.db.value("select version from wi.model where task = 'carry' and status = 'active'")
    audit = c.db.one("""select count(*)::int as n, count(*) filter (where (q.answer = 'yes') = (q.model_score >= 0.5))::int as good from wi.question q where q.kind = 'is_movement' and q.reason = 'audit' and q.answer in ('yes', 'no')""")
    assert audit
    lines = [Line(c.say("learning_right", right=audit["good"], n=audit["n"])) if audit["n"] >= 10 else Line(c.say("learning_right_few"))]
    from ..core.wording import LEARNING

    lines += [Line(fill(LEARNING[d["reason"]], c.lang, d["numbers"])) for d in c.db.all("select reason, numbers from wi.model_decision where task = 'carry' order by id desc limit 1") if d["reason"] in LEARNING]
    return c.answer(c.say("learning", yes=n, version=version or "–"), lines, "/learning")


def help_(c: Context) -> Answer:
    return c.answer(c.say("help"), examples=[example(k, c.lang) for k in _allowed_examples(c.can)[:6]])


def thanks(c: Context) -> Answer:
    return c.answer(c.say("thanks"))


def unknown(c: Context) -> Answer:
    return c.answer(c.say("unknown"), examples=[example(k, c.lang) for k in _allowed_examples(c.can)[:4]])


def _allowed_examples(can: frozenset[str]) -> list[str]:
    need = {"differences": "invoice.check", "unverified": "evidence.view", "happened": "evidence.view", "proof": "evidence.view", "owed": "finance.view", "people": "people.manage", "cameras": "evidence.view", "check": "case.resolve"}
    return [k for k in EXAMPLES if k not in need or need[k] in can]


# question: (the right it needs, the function)
ANSWERS: dict[str, tuple[str | None, Callable[[Context], Answer]]] = {
    "stock_of": ("stock.view", stock_of), "stock": ("stock.view", stock), "low_stock": ("stock.view", low_stock), "place_of": ("stock.view", place_of), "place": ("stock.view", place), "carton": ("stock.view", carton),
    "arrived": ("stock.view", arrived), "sent": ("stock.view", sent), "delivery": ("stock.view", delivery), "dispatch": ("stock.view", dispatch), "bill_differences": ("invoice.check", bill_differences), "bills": ("invoice.check", bills), "bill": ("invoice.check", bill),
    "unverified": ("evidence.view", unverified), "cases": ("invoice.check", open_cases), "questions": ("review.answer", questions), "supplier": ("finance.view", supplier), "suppliers": ("finance.view", suppliers), "money": ("finance.view", money), "price": ("invoice.check", price),
    "people": ("people.manage", who), "presence": ("evidence.view", presence), "cameras": ("evidence.view", cameras), "happened": ("evidence.view", happened), "evidence": ("evidence.view", evidence), "opened": ("evidence.view", opened),
    "counts": ("stock.count", counts), "learning": ("review.answer", learning), "help": (None, help_), "thanks": (None, thanks), "unknown": (None, unknown),
}


def answer(db: Db, ask: Ask, site: Row, person: Row, now: dt.datetime | None = None, lang: str | None = None) -> Answer:
    can = frozenset(r["action"] for r in db.all("select action from wi.permission where role = %s", (person["role"],)))
    c = Context(db, site, lang or person["language"], can, now or dt.datetime.now(dt.UTC), ask)
    need, make = ANSWERS[ask.intent]
    if need and need not in can:
        return c.answer(c.say("not_allowed"))
    return make(c)
