"""Reports. Every number is counted from the records at the moment it is asked for, never estimated.

Where a camera was not watching, the report says so: "nothing was seen" and "nobody was looking" are
different things."""

from __future__ import annotations

import datetime as dt
from collections.abc import Sequence
from typing import Any

from ..db import Database, Row, Tx
from .clock import day_span, today
from .money import rupees
from .tell import cases
from .wording import REPORT, cartons, deliveries_n, dispatches_n, fill, pieces

Db = Database | Tx


def site_of(db: Db) -> Row:
    site = db.one("select * from wi.site")
    if site is None:
        raise LookupError("This warehouse is not set up yet.")
    return site


# --- one day ------------------------------------------------------------------------------------------


def day(db: Db, when: dt.date, lang: str = "en", site: Row | None = None) -> Row:
    """Everything about one day: what came, what went, what the cameras saw, and what is still open."""
    site = site or site_of(db)
    a, b = day_span(when, site)
    gate = db.one("select * from wi.gate_day(%s)", (when,)) or {}
    out: Row = {
        "day": when, "site": site["name"], "gate": gate, "deliveries": deliveries(db, a, b), "dispatches": dispatches(db, a, b), "bills": bills(db, "i.created_at >= %s and i.created_at < %s", (a, b)),
        "payments": db.all("""select y.id, y.amount_paisa, y.method, y.paid_on, s.name as supplier from wi.payment y join wi.supplier s on s.id = y.supplier_id
                               where y.created_at >= %s and y.created_at < %s order by y.created_at""", (a, b)),
        "inside": _inside(db, a, b), "blind": blind(db, a, b), "stock": stock_at(db, b),
        "after_hours": db.value("""select count(*) from wi."case" where kind = 'after_hours' and opened_at >= %s and opened_at < %s""", (a, b)),
        "cases": {**(db.one("""select count(*) filter (where opened_at >= %(a)s and opened_at < %(b)s)::int as opened, count(*) filter (where closed_at >= %(a)s and closed_at < %(b)s)::int as closed,
                                     count(*) filter (where state = 'open')::int as open from wi."case" """, {"a": a, "b": b}) or {}),
                  "list": cases(db, "k.opened_at >= %s and k.opened_at < %s", (a, b), lang, site["timezone"], 20)},
        "questions": db.one("""select count(*) filter (where answered_at >= %(a)s and answered_at < %(b)s)::int as answered, count(*) filter (where answer is null and withdrawn_at is null)::int as waiting
                                 from wi.question""", {"a": a, "b": b}),
        "seal": seal(db, b),
    }
    return out


def day_text(r: Row, lang: str, money: bool = True) -> list[str]:
    """The day in a few lines: for WhatsApp, for the screen and for reading aloud."""
    say = lambda key, **v: fill(REPORT[key], lang, v)  # noqa: E731
    g = r["gate"]
    came = [d for d in r["deliveries"] if d["state"] == "verified"]
    went = [d for d in r["dispatches"] if d["state"] == "closed"]
    lines = [say("in_line", cartons=cartons(sum(d["cartons"] for d in came), lang), deliveries=deliveries_n(len(came), lang)) if came else say("in_none"),
             say("out_line", cartons=cartons(sum(d["cartons"] for d in went), lang), dispatches=dispatches_n(len(went), lang)) if went else say("out_none")]
    if g.get("seen_in") or g.get("seen_out"):
        lines.append(fill(REPORT["seen_line"], lang, {"in": g["seen_in"], "out": g["seen_out"]}))
    if g.get("unsure"):
        lines.append(say("unsure_line", n=g["unsure"]))
    if (g.get("gate_blind_minutes") or 0) >= 5:
        lines.append(say("blind_line", n=g["gate_blind_minutes"]))
    if r["inside"]["opened_cartons"] or r["inside"]["taken_pieces"]:
        lines.append(say("opened_line", cartons=cartons(r["inside"]["opened_cartons"], lang), pieces=pieces(r["inside"]["taken_pieces"], lang)))
    if r["bills"] and money:
        lines.append(say("bills_line", n=len(r["bills"]), total=rupees(sum(x["total_paisa"] or 0 for x in r["bills"]))))
    lines.append(say("cases_line", n=r["cases"]["open"]) if r["cases"]["open"] else say("cases_none"))
    if r["questions"]["waiting"]:
        lines.append(say("questions_line", n=r["questions"]["waiting"]))
    have = r["stock"]
    lines.append(say("stock_line", pieces=pieces(have["pieces"], lang), value=rupees(have["value_paisa"])) if money and have["value_paisa"] else say("stock_line_plain", pieces=pieces(have["pieces"], lang)))
    if r["seal"]:
        lines.append(say("seal_line", seal=r["seal"]["short"]))
    return lines


def seal(db: Db, before: dt.datetime) -> Row | None:
    """The hash of the last event before a moment. Whoever keeps this short text (it is in every daily
    WhatsApp summary) can prove later that no older record was changed."""
    e = db.one("select id, at, encode(hash, 'hex') as hash from wi.event where at < %s order by id desc limit 1", (before,))
    return {**e, "short": f"{e['id']}-{e['hash'][:12]}"} if e else None


def _inside(db: Db, a: dt.datetime, b: dt.datetime) -> Row:
    row = db.one(
        """select count(*) filter (where kind = 'carton_moved')::int as moved, count(*) filter (where kind = 'stock_counted')::int as counted,
                  count(*) filter (where kind = 'carton_labelled')::int as labelled,
                  (count(*) filter (where kind = 'carton_opened') + coalesce(sum((data->>'cartons')::int) filter (where kind = 'cartons_opened'), 0))::int as opened_cartons,
                  coalesce(sum(abs((data->>'pieces')::int)) filter (where kind = 'pieces_taken'), 0)::int as taken_pieces,
                  coalesce(sum(abs((data->>'pieces')::int)) filter (where kind = 'stock_damaged'), 0)::int as damaged_pieces
             from wi.event where at >= %s and at < %s and kind in ('carton_moved', 'stock_counted', 'carton_labelled', 'carton_opened', 'cartons_opened', 'pieces_taken', 'stock_damaged')""", (a, b))
    assert row
    row["seen_movements"] = db.value("select count(*) from wi.movement where started_at >= %s and started_at < %s and verdict in ('yes', 'auto_yes')", (a, b))
    return row


def blind(db: Db, a: dt.datetime, b: dt.datetime) -> list[Row]:
    """Minutes in which a camera was not watching, longest first."""
    return db.all(
        """select c.id, c.name, c.is_gate, round(sum(extract(epoch from least(coalesce(g.to_at, now()), %(b)s) - greatest(g.from_at, %(a)s))) / 60)::int as minutes
             from wi.camera_gap g join wi.camera c on c.id = g.camera_id where g.from_at < %(b)s and coalesce(g.to_at, now()) > %(a)s group by c.id having
                  sum(extract(epoch from least(coalesce(g.to_at, now()), %(b)s) - greatest(g.from_at, %(a)s))) >= 30 order by minutes desc""", {"a": a, "b": b})


# --- goods in and out ---------------------------------------------------------------------------------


def deliveries(db: Db, a: dt.datetime, b: dt.datetime) -> list[Row]:
    return db.all(
        """select r.id, r.code, r.state::text as state, r.opened_at, r.counted_at, r.verified_at, r.vehicle, s.name as supplier, r.supplier_id, r.invoice_id, coalesce(i.number, i.code) as invoice,
                  coalesce(l.cartons, 0)::int as cartons, coalesce(l.pieces, 0)::int as pieces, coalesce(l.damaged, 0)::int as damaged,
                  case when r.invoice_id is null then null else (select count(*) from wi.invoice_compare(r.invoice_id, r.id) x where x.difference <> 0)::int end as differences
             from wi.receiving r left join wi.supplier s on s.id = r.supplier_id left join wi.invoice i on i.id = r.invoice_id
             left join (select receiving_id, sum(cartons) cartons, sum(cartons * pack_size + loose_pieces) pieces, sum(damaged_pieces) damaged from wi.receiving_line group by 1) l on l.receiving_id = r.id
            where r.state <> 'cancelled' and coalesce(r.verified_at, r.opened_at) >= %s and coalesce(r.verified_at, r.opened_at) < %s order by r.opened_at""", (a, b))


def dispatches(db: Db, a: dt.datetime, b: dt.datetime) -> list[Row]:
    return db.all(
        """select d.id, d.code, d.state::text as state, d.created_at, d.authorised_at, d.closed_at, d.vehicle, d.driver, c.name as customer, d.customer_id,
                  case when d.state in ('closed', 'loading') then coalesce(g.cartons, 0) else coalesce(l.cartons, 0) end::int as cartons,
                  case when d.state in ('closed', 'loading') then coalesce(g.pieces, 0) else coalesce(l.pieces, 0) end::int as pieces
             from wi.dispatch d left join wi.customer c on c.id = d.customer_id
             left join (select dispatch_id, sum(cartons) cartons, sum(pieces) pieces from wi.dispatch_line group by 1) l on l.dispatch_id = d.id
             left join (select dispatch_id, count(distinct carton_id) + coalesce(sum(pieces / nullif(pack_size, 0)) filter (where account = 'bulk'), 0) cartons, sum(pieces) pieces
                          from wi.dispatch_load where undone_at is null group by 1) g on g.dispatch_id = d.id
            where d.state <> 'cancelled' and coalesce(d.closed_at, d.created_at) >= %s and coalesce(d.closed_at, d.created_at) < %s order by d.created_at""", (a, b))


def bills(db: Db, where: str, params: Sequence[Any], limit: int = 200) -> list[Row]:
    return db.all(
        f"""select i.id, i.code, i.number, i.supplier_id, i.supplier_name as supplier, i.invoice_date, i.total_paisa, i.paid_paisa, i.status, i.state::text as state, i.created_at, i.document_id, i.document_source::text as source,
                   i.confidence, (select count(*) from wi.invoice_line l where l.invoice_id = i.id)::int as lines, (select coalesce(sum(cartons), 0) from wi.invoice_line l where l.invoice_id = i.id)::int as cartons
              from wi.invoice_status i where {where} order by i.created_at desc limit %s""", [*params, limit])


# --- stock and money -----------------------------------------------------------------------------------


def stock(db: Db, where: str = "s.active", params: Sequence[Any] = (), limit: int = 500) -> list[Row]:
    """Stock on hand. `days_left`: how long it lasts at the speed of the last four weeks; unknown when nothing went out."""
    return db.all(
        f"""with used as (select e.product_id, -sum(e.pieces) as pieces from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id
                          where t.kind in ('dispatch', 'reverse') and e.account in ('bulk', 'carton', 'loose') and t.at > now() - interval '28 days' group by 1),
                  first as (select product_id, min(t.at) as at from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id group by 1)
            select s.*, u.pieces as used_pieces, s.pieces <= coalesce(s.low_stock_pieces, -1) as low,
                   case when u.pieces > 0 then round(s.pieces / (u.pieces / greatest(least(extract(epoch from now() - f.at) / 86400, 28), 1)))::int end as days_left
              from wi.stock_value s left join used u on u.product_id = s.product_id left join first f on f.product_id = s.product_id
             where {where} order by (s.pieces <= coalesce(s.low_stock_pieces, -1)) desc, lower(s.name), s.brand limit %s""", [*params, limit])


def low_stock(db: Db) -> list[Row]:
    """Below the owner's own limit, or gone within a week at the present speed."""
    rows = stock(db, "s.active and (s.pieces <= coalesce(s.low_stock_pieces, -1) or u.pieces > 0)", (), 2000)
    return sorted((r for r in rows if r["low"] or (r["days_left"] is not None and r["days_left"] <= 7)), key=lambda r: (r["days_left"] is None, r["days_left"] or 0, r["name"]))


def stock_at(db: Db, moment: dt.datetime) -> Row:
    """Stock at a past moment, added up from the ledger, at the latest purchase price known now."""
    row = db.one(
        """with had as (select e.product_id, sum(e.pieces) as pieces from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id
                         where e.account in ('bulk', 'carton', 'loose') and t.at < %s group by 1)
           select coalesce(sum(h.pieces), 0)::int as pieces, coalesce(round(sum(h.pieces * c.piece_cost_paisa)), 0)::bigint as value_paisa,
                  count(*) filter (where c.piece_cost_paisa is null and h.pieces > 0)::int as without_price
             from had h left join wi.product_cost c on c.product_id = h.product_id""", (moment,))
    assert row
    return row


def money(db: Db, first: dt.date, last: dt.date, site: Row | None = None) -> Row:
    """Bought, paid, owed, and what left the warehouse, at purchase price."""
    site = site or site_of(db)
    a, b = day_span(first, site)[0], day_span(last, site)[1]
    flows = db.all(
        """select t.kind::text as kind, sum(e.pieces)::int as pieces, coalesce(round(sum(e.pieces * c.piece_cost_paisa)), 0)::bigint as value_paisa
             from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id left join wi.product_cost c on c.product_id = e.product_id
            where e.account in ('bulk', 'carton', 'loose') and t.at >= %s and t.at < %s and t.kind not in ('open', 'take', 'label') group by 1 order by 1""", (a, b))
    accounts = db.all("select * from wi.supplier_account where bills > 0 or paid_paisa <> 0 order by owed_paisa desc, name")
    return {
        "from": first, "to": last,
        "billed_paisa": db.value("select coalesce(sum(total_paisa), 0)::bigint from wi.invoice where state = 'confirmed' and coalesce(invoice_date, created_at::date) between %s and %s", (first, last)),
        "bills": db.value("select count(*) from wi.invoice where state = 'confirmed' and coalesce(invoice_date, created_at::date) between %s and %s", (first, last)),
        "paid_paisa": db.value("select coalesce(sum(amount_paisa), 0)::bigint from wi.payment where paid_on between %s and %s", (first, last)),
        "owed_paisa": sum(x["owed_paisa"] for x in accounts), "claim_paisa": sum(x["claim_paisa"] for x in accounts), "suppliers": accounts,
        "flows": flows, "before": stock_at(db, a), "after": stock_at(db, b),
    }


def flow_by_day(db: Db, first: dt.date, last: dt.date, site: Row | None = None) -> list[Row]:
    """Pieces in and out, and cartons seen at the gate, for every day of a span (also days with nothing)."""
    site = site or site_of(db)
    return db.all(
        """with days as (select d::date as day, d::date::timestamp at time zone %(zone)s as a, (d::date + 1)::timestamp at time zone %(zone)s as b from generate_series(%(first)s::date, %(last)s::date, interval '1 day') d),
                lines as (select t.at, t.kind, e.pieces from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id where e.account in ('bulk', 'carton', 'loose') and t.kind in ('receive', 'dispatch', 'return_in', 'return_out', 'opening')),
                moved as (select started_at as at, direction, cartons from wi.movement where direction in ('in', 'out') and verdict in ('yes', 'auto_yes'))
           select d.day, coalesce((select sum(pieces) from lines l where l.at >= d.a and l.at < d.b and pieces > 0), 0)::int as pieces_in,
                  coalesce((select -sum(pieces) from lines l where l.at >= d.a and l.at < d.b and pieces < 0), 0)::int as pieces_out,
                  coalesce((select sum(cartons) from moved m where m.at >= d.a and m.at < d.b and direction = 'in'), 0)::int as seen_in,
                  coalesce((select sum(cartons) from moved m where m.at >= d.a and m.at < d.b and direction = 'out'), 0)::int as seen_out
             from days d order by d.day""", {"zone": site["timezone"], "first": first, "last": last})


def product_history(db: Db, product: Any, days: int = 60, site: Row | None = None) -> list[Row]:
    """The stock of one product at the end of each day."""
    site = site or site_of(db)
    return db.all(
        """with days as (select d::date as day, (d::date + 1)::timestamp at time zone %(zone)s as b from generate_series(%(today)s::date - %(days)s::int, %(today)s::date, interval '1 day') d),
                lines as (select t.at, e.pieces from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id where e.product_id = %(product)s and e.account in ('bulk', 'carton', 'loose'))
           select d.day, coalesce((select sum(pieces) from lines l where l.at < d.b), 0)::int as pieces from days d order by d.day""",
        {"zone": site["timezone"], "today": today(site), "days": days, "product": product})


# --- people --------------------------------------------------------------------------------------------

DOINGS = {
    "scanned": ("carton_moved", "carton_labelled"), "opened": ("carton_opened", "cartons_opened", "pieces_taken"), "loaded": ("carton_loaded", "goods_loaded", "dispatch_closed"),
    "received": ("delivery_opened", "delivery_line_counted", "delivery_counted"), "counted": ("stock_counted",),
    "approved": ("delivery_verified", "dispatch_authorised", "count_approved", "count_rejected", "invoice_confirmed", "case_closed"), "answered": ("question_answered", "movement_answered", "boxes_corrected"),
}


def people(db: Db, a: dt.datetime, b: dt.datetime) -> list[Row]:
    """What each person recorded, and their hours. It counts records, it does not rank people."""
    columns = ", ".join(f"count(*) filter (where e.kind = any(%({k})s))::int as {k}" for k in DOINGS)
    return db.all(
        f"""with did as (select e.person_id, {columns}, min(e.at) as first_at, max(e.at) as last_at, count(*)::int as records from wi.event e
                          where e.person_id is not null and e.at >= %(a)s and e.at < %(b)s and e.kind not in ('signed_in') group by 1),
                 hours as (select person_id, round(sum(extract(epoch from least(coalesce(ended_at, now()), %(b)s) - greatest(started_at, %(a)s))) / 60)::int as minutes,
                                  bool_or(ended_at is null) as here from wi.shift where started_at < %(b)s and coalesce(ended_at, now()) > %(a)s group by 1)
            select p.id, p.name, p.role::text as role, p.badge_tag, h.minutes, coalesce(h.here, false) as here, d.first_at, d.last_at, coalesce(d.records, 0) as records, {", ".join(f"coalesce(d.{k}, 0) as {k}" for k in DOINGS)},
                   (select count(*) from wi.movement m where m.person_id = p.id and m.started_at >= %(a)s and m.started_at < %(b)s and m.verdict in ('yes', 'auto_yes'))::int as carries_seen
              from wi.person p left join did d on d.person_id = p.id left join hours h on h.person_id = p.id where p.active or d.records > 0 order by p.role, p.name""",
        {"a": a, "b": b, **{k: list(v) for k, v in DOINGS.items()}})
