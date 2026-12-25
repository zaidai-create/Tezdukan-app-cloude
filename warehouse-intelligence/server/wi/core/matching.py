"""Connects what the cameras saw with what people recorded.

A movement either has a record that explains it, or a person is asked to look. Nothing here decides
that somebody did something wrong, and nothing here can change stock."""

from __future__ import annotations

import datetime as dt
import math
import random
import statistics
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Any

from ..db import Row, Tx

MINUTE = dt.timedelta(minutes=1)
SURE = ("yes", "auto_yes")


@dataclass(frozen=True)
class Rules:
    early: dt.timedelta = 45 * MINUTE  # goods may move before the record is made on the phone
    late: dt.timedelta = 20 * MINUTE  # … and shortly after it was closed
    longest: dt.timedelta = 12 * 60 * MINUTE  # a delivery that was opened and forgotten does not explain everything after it
    grace: dt.timedelta = 10 * MINUTE  # a record may still be on its way: nobody is asked before
    burst: dt.timedelta = 30 * MINUTE  # unexplained movements close together are one case, not fifty
    opening: dt.timedelta = 45 * MINUTE


RULES = Rules()


def rules_of(tx: Tx) -> Rules:
    """A busy gate gives a record ten minutes to arrive before anybody is asked. Somebody who tries the
    system out on one table wants to see at once that nothing was approved."""
    minutes = tx.value("select (settings ->> 'grace_minutes')::float8 from wi.site")
    return replace(RULES, grace=minutes * MINUTE) if minutes is not None and 0 <= minutes <= 120 else RULES


def now_utc() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


# --- one movement ------------------------------------------------------------------------------------


def match_movement(tx: Tx, movement: Any, now: dt.datetime | None = None, rules: Rules | None = None) -> str | None:
    """Finds the record that explains a movement. Returns its new state."""
    rules = rules or rules_of(tx)
    now = now or now_utc()
    m = tx.one(
        """select m.*, f.kind::text as from_kind, t.kind::text as to_kind from wi.movement m
             left join wi.zone f on f.id = m.from_zone_id left join wi.zone t on t.id = m.to_zone_id where m.id = %s for update of m""", (movement,))
    if m is None or m["match_state"] in ("matched", "explained"):
        return m and m["match_state"]
    old_case = m["match_id"] if m["match_type"] == "case" else None
    if m["verdict"] in ("no", "auto_no"):
        return _set(tx, m, "not_needed", None, None, old_case, "not_a_movement")
    found = _explain(tx, m, rules)
    if found:
        return _set(tx, m, "matched", found[0], found[1], old_case, "record_found")
    if not _needs_record(m):
        return _set(tx, m, "not_needed", None, None, old_case, "record_found")
    if _may_still_come(tx, m, now, rules):
        if m["match_state"] != "open":
            tx.run("update wi.movement set match_state = 'open' where id = %s", (m["id"],))
        tx.call("job_add", "match_movement", {"movement": str(m["id"])}, f"match_movement {m['id']}", max(now, m["ended_at"]) + rules.grace)
        return "open"
    if m["verdict"] in SURE:
        _join_case(tx, m, rules)
    elif m["match_state"] != "unmatched":
        tx.run("update wi.movement set match_state = 'unmatched' where id = %s", (m["id"],))
    return "unmatched"


def _set(tx: Tx, m: Row, state: str, kind: str | None, record: Any, old_case: Any, outcome: str) -> str:
    tx.run("update wi.movement set match_state = %s, match_type = %s, match_id = %s where id = %s", (state, kind, record, m["id"]))
    if old_case:
        tx.call("case_refresh", old_case, outcome)
    return state


def _needs_record(m: Row) -> bool:
    """Carrying cartons about inside needs no paper. Goods that cross the gate do, and so does
    bringing a carton to the table where cartons are opened (handling one there does not)."""
    return m["direction"] in ("in", "out") or (m["to_kind"] == "opening" and m["from_zone_id"] != m["to_zone_id"])


def _explain(tx: Tx, m: Row, rules: Rules) -> tuple[str, Any] | None:
    if m["direction"] == "out":
        return _dispatch_for(tx, m, rules) or _return_for(tx, m, "return_out")
    if m["direction"] == "in":
        return _delivery_for(tx, m, rules) or _return_for(tx, m, "return_in")
    if m["to_kind"] == "opening":
        return _opening_for(tx, m, rules)
    if m["carton_id"]:
        scan = tx.value("""select 1 from wi.carton_move where carton_id = %s and why = 'scanned' and at between %s and %s limit 1""",
                        (m["carton_id"], m["started_at"] - rules.late, m["ended_at"] + rules.late))
        return ("scan", m["carton_id"]) if scan else None
    return None


def _dispatch_for(tx: Tx, m: Row, rules: Rules) -> tuple[str, Any] | None:
    rows = tx.all(
        """select d.id, d.state, exists (select 1 from wi.dispatch_load l where l.dispatch_id = d.id and l.undone_at is null and l.carton_id = %(carton)s) as has_it
             from wi.dispatch d where d.state in ('authorised', 'loading', 'closed')
              and d.authorised_at - %(early)s <= %(at)s and coalesce(d.closed_at, d.valid_until) + %(late)s >= %(at)s
            order by has_it desc, (d.state = 'loading') desc, d.loading_at desc nulls last, d.authorised_at desc""",
        {"carton": m["carton_id"], "at": m["started_at"], "early": rules.early, "late": rules.late})
    if not rows:
        return None
    if m["carton_id"] and not rows[0]["has_it"]:
        return None  # the label was read, and this carton is on no dispatch
    return "dispatch", rows[0]["id"]


def _delivery_for(tx: Tx, m: Row, rules: Rules) -> tuple[str, Any] | None:
    own = tx.value("select receiving_id from wi.carton where id = %s", (m["carton_id"],)) if m["carton_id"] else None
    row = tx.one(
        """select id from wi.receiving where state <> 'cancelled' and opened_at - %(early)s <= %(at)s
              and coalesce(counted_at, opened_at + %(longest)s) + %(late)s >= %(at)s
            order by (id = %(own)s) desc nulls last, (state = 'open') desc, abs(extract(epoch from opened_at - %(at)s)) limit 1""",
        {"at": m["started_at"], "early": rules.early, "late": rules.late, "longest": rules.longest, "own": own})
    return ("receiving", row["id"]) if row else None


def _return_for(tx: Tx, m: Row, kind: str) -> tuple[str, Any] | None:
    row = tx.one("select authorisation_id from wi.ledger_tx where kind = %s and at between %s and %s order by abs(extract(epoch from at - %s)) limit 1",
                 (kind, m["started_at"] - 60 * MINUTE, m["ended_at"] + 120 * MINUTE, m["started_at"]))
    return ("return", row["authorisation_id"]) if row else None


def _opening_for(tx: Tx, m: Row, rules: Rules) -> tuple[str, Any] | None:
    row = tx.one(
        """select e.subject_id from wi.event e where e.kind in ('carton_opened', 'cartons_opened', 'pieces_taken') and e.at between %(a)s and %(b)s
              and (%(carton)s::uuid is null or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = 'carton' and l.id = %(carton)s))
            order by e.at limit 1""",
        {"a": m["started_at"] - rules.grace, "b": m["ended_at"] + rules.opening, "carton": m["carton_id"]})
    return ("scan", row["subject_id"]) if row else None


def _may_still_come(tx: Tx, m: Row, now: dt.datetime, rules: Rules) -> bool:
    wait = rules.opening if m["direction"] == "inside" else rules.grace
    if now < m["ended_at"] + wait:
        return True
    # The carton is known but not scanned onto the dispatch that is being loaded right now.
    return bool(m["direction"] == "out" and m["carton_id"] and tx.value(
        """select 1 from wi.dispatch where state in ('authorised', 'loading') and authorised_at - %s <= %s and valid_until > %s limit 1""", (rules.early, m["started_at"], now)))


CASE = {"out": ("out_without_dispatch", 5.0), "in": ("in_without_delivery", 2.0), "inside": ("opening_without_record", 1.5)}


def _join_case(tx: Tx, m: Row, rules: Rules) -> None:
    kind, weight = CASE[m["direction"]]
    if m["match_type"] == "case":
        return  # already in one
    near = None
    if not m["carton_id"]:
        near = tx.value(
            """select id from wi."case" where kind = %s and state = 'open' and data ? 'first' and not data ? 'carton'
                  and (data->>'last')::timestamptz >= %s and (data->>'first')::timestamptz <= %s order by opened_at desc limit 1""",
            (kind, m["started_at"] - rules.burst, m["ended_at"] + rules.burst))
    if near is None:
        links: Row = {"movement": str(m["id"]), "zone": [str(z) for z in (m["from_zone_id"], m["to_zone_id"]) if z]}
        data: Row = {"first": m["started_at"].isoformat(), "last": m["ended_at"].isoformat(), "movements": 1, "cartons": m["cartons"], "after_hours": m["after_hours"]}
        if m["carton_id"]:
            c = tx.one("select code, product_id, pieces from wi.carton_now where id = %s", (m["carton_id"],))
            assert c
            data |= {"carton": c["code"], "pieces": c["pieces"], "product": str(c["product_id"])}
            links |= {"carton": str(m["carton_id"]), "product": str(c["product_id"])}
        near = tx.call("case_open", kind, "movement", m["id"], data, weight + (3 if m["after_hours"] else 0) + (1 if m["carton_id"] else 0), links)
    tx.run("update wi.movement set match_state = 'unmatched', match_type = 'case', match_id = %s where id = %s", (near, m["id"]))
    tx.call("case_refresh", near)
    for e in tx.all("select snapshot_id, clip_id from wi.movement_view where movement_id = %s", (m["id"],)):
        for evidence in e.values():
            tx.run("update wi.evidence set keep = true where id = %s", (evidence,))
            tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, 'case', %s) on conflict do nothing", (evidence, near))


# --- a record was made or closed --------------------------------------------------------------------


def match_window(tx: Tx, kind: str, record: Any, now: dt.datetime | None = None, rules: Rules | None = None) -> int:
    """A dispatch or delivery was approved or finished: look again at movements without a record."""
    rules = rules or rules_of(tx)
    now = now or now_utc()
    span = _span(tx, kind, record, rules)
    if span is None:
        return 0
    start, end, finished = span
    rows = tx.all("""select id from wi.movement where match_state in ('open', 'unmatched') and direction = %s and started_at between %s and %s order by started_at""",
                  ("out" if kind == "dispatch" else "in", start, end))
    for r in rows:
        match_movement(tx, r["id"], now, rules)
    if finished:
        tx.call("job_add", "gate_check", {kind: str(record)}, f"gate_check {record}", max(now, end + 2 * MINUTE))
    return len(rows)


def _span(tx: Tx, kind: str, record: Any, rules: Rules) -> tuple[dt.datetime, dt.datetime, bool] | None:
    if kind == "dispatch":
        d = tx.one("select state::text, authorised_at, closed_at, valid_until from wi.dispatch where id = %s", (record,))
        if d is None or d["authorised_at"] is None or d["state"] == "cancelled":
            return None
        return d["authorised_at"] - rules.early, (d["closed_at"] or d["valid_until"]) + rules.late, d["state"] == "closed"
    r = tx.one("select state::text, opened_at, counted_at from wi.receiving where id = %s", (record,))
    if r is None or r["state"] == "cancelled":
        return None
    return r["opened_at"] - rules.early, (r["counted_at"] or r["opened_at"] + rules.longest) + rules.late, r["state"] == "verified"


ENOUGH = 8  # finished records before "usual for this warehouse" means anything


def gate_check(tx: Tx, kind: str, record: Any, rules: Rules | None = None) -> Row | None:
    """Cartons on record next to cartons seen at the gate, for one finished dispatch or delivery."""
    rules = rules or rules_of(tx)
    span = _span(tx, kind, record, rules)
    if span is None or not tx.value("select exists (select 1 from wi.camera where is_gate and enabled and gate_line is not null)"):
        return None
    if kind == "dispatch":
        recorded = tx.value(
            """select count(distinct carton_id) + coalesce(sum(pieces / pack_size) filter (where account = 'bulk'), 0) + count(*) filter (where account = 'loose')
                 from wi.dispatch_load where dispatch_id = %s and undone_at is null""", (record,))
    else:
        recorded = tx.value("select coalesce(sum(cartons + (loose_pieces > 0)::int), 0) from wi.receiving_line where receiving_id = %s", (record,))
    recorded = int(recorded)
    seen = tx.one(
        """select coalesce(sum(cartons) filter (where verdict in ('yes', 'auto_yes')), 0)::int seen, count(*) filter (where verdict in ('pending', 'unsure'))::int unsure,
                  coalesce(sum(cartons * case when verdict in ('yes', 'auto_yes') then 1 when verdict in ('no', 'auto_no') then 0 else score end), 0)::float likely,
                  min(started_at) a, max(ended_at) b from wi.movement where match_type = %s and match_id = %s""", (kind, record))
    assert seen
    # The whole time of loading or unloading, not only the part in which something was seen.
    work = tx.one("select coalesce(loading_at, authorised_at) a, closed_at b from wi.dispatch where id = %s" if kind == "dispatch" else "select opened_at a, counted_at b from wi.receiving where id = %s", (record,))
    assert work
    start, end = min(work["a"], seen["a"] or work["a"]), max(work["b"] or work["a"], seen["b"] or work["a"])
    blind = tx.value(
        """select coalesce(ceil(sum(extract(epoch from least(coalesce(g.to_at, now()), %(b)s) - greatest(g.from_at, %(a)s))) / 60), 0)::int
             from wi.camera_gap g join wi.camera c on c.id = g.camera_id where c.is_gate and g.from_at < %(b)s and coalesce(g.to_at, now()) > %(a)s""", {"a": start, "b": end})
    earlier = tx.all("""select likely, recorded from wi.gate_check where subject_type = %s and subject_id <> %s and blind_minutes = 0 and recorded >= 3 order by at desc limit 40""", (kind, record))
    usual, unusual = _unusual(kind, recorded, seen["seen"], seen["likely"], earlier)
    unusual = unusual and blind == 0
    row = {"from_at": start, "to_at": end, "recorded": recorded, "seen": seen["seen"], "unsure": seen["unsure"], "likely": seen["likely"], "blind_minutes": blind, "usual": usual, "unusual": unusual}
    tx.run("delete from wi.gate_check where subject_type = %s and subject_id = %s", (kind, record))
    tx.insert("gate_check", {"subject_type": kind, "subject_id": record, **row}, "subject_id")
    code = tx.value(f"select code from wi.{kind} where id = %s", (record,))
    if unusual:
        tx.call("case_open", "gate_difference", kind, record, {"code": code, "recorded": recorded, "seen": max(seen["seen"], round(seen["likely"])), "unsure": seen["unsure"], "usual": usual}, 3.0, {})
    else:
        tx.call("case_settled", "gate_difference", kind, record, "counts_fit")
    return row


def _unusual(kind: str, recorded: int, seen: int, likely: float, earlier: Sequence[Row]) -> tuple[float | None, bool]:
    """`likely` counts every movement by how sure the model is of it. A count of the sure ones alone would
    jump on the day the model is trusted to decide by itself, although the same goods pass."""
    shares = [r["likely"] / r["recorded"] for r in earlier]
    if len(shares) < ENOUGH:
        # Too little experience. Only clearly more goods leaving than recorded is worth a question.
        return None, kind == "dispatch" and seen > recorded + max(2, 0.25 * recorded)
    usual = statistics.median(shares)
    spread = max(1.4826 * statistics.median(abs(s - usual) for s in shares), 0.06)
    room = 3 * spread * recorded + 1.5
    return usual, likely > usual * recorded + room if kind == "dispatch" else likely < usual * recorded - room


# --- people outside opening hours --------------------------------------------------------------------


def match_presence(tx: Tx, now: dt.datetime | None = None, rules: Rules | None = None) -> int:
    """Somebody was here while the warehouse is closed: one question for the whole visit."""
    rules = rules or rules_of(tx)
    now = now or now_utc()
    rows = tx.all("select * from wi.presence where after_hours and case_id is null and from_at > %s order by from_at for update", (now - dt.timedelta(days=2),))
    for p in rows:
        near = tx.one(
            """select * from wi."case" where kind = 'after_hours' and (data->>'last')::timestamptz >= %s and (data->>'first')::timestamptz <= %s
                order by opened_at desc limit 1""", (p["from_at"] - 60 * MINUTE, p["to_at"] + 60 * MINUTE))
        if near and near["state"] == "closed":
            tx.run("update wi.presence set case_id = %s where id = %s", (near["id"], p["id"]))
            continue  # a person already said who it was
        data: Row = dict(near["data"]) if near else {"zones": [], "people": 0, "visits": 0}
        zone = str(p["zone_id"]) if p["zone_id"] else None
        data |= {
            "first": min(data.get("first", p["from_at"].isoformat()), p["from_at"].isoformat()), "last": max(data.get("last", p["to_at"].isoformat()), p["to_at"].isoformat()),
            "people": max(data["people"], p["people"]), "visits": data["visits"] + 1, "zones": sorted({*data["zones"], *([zone] if zone else [])}),
        }
        subject = near["subject_id"] if near else p["id"]
        case = tx.call("case_open", "after_hours", "presence", subject, data, 7.0, {"camera": str(p["camera_id"]), **({"zone": zone} if zone else {})})
        tx.run("update wi.presence set case_id = %s where id = %s", (case, p["id"]))
        if data["visits"] <= 4:
            end = min(p["to_at"], p["from_at"] + dt.timedelta(seconds=40))
            proof = tx.insert("evidence", {"kind": "clip", "camera_id": p["camera_id"], "from_at": p["from_at"] - dt.timedelta(seconds=2), "to_at": end, "keep": True}, "id")["id"]
            tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, 'case', %s)", (proof, case))
    return len(rows)


# --- labels read by a camera -------------------------------------------------------------------------


def match_label(tx: Tx, carton: Any, camera: Any, at: dt.datetime) -> None:
    c = tx.one("select c.*, p.name product from wi.carton c join wi.product p on p.id = c.product_id where c.id = %s", (carton,))
    if c is None:
        return
    if c["state"] in ("dispatched", "returned"):
        gone = tx.value("select max(at) from wi.carton_move where carton_id = %s and why in ('dispatched', 'returned')", (carton,)) or c["updated_at"]
        if at > gone + 10 * MINUTE:
            tx.call("case_open", "carton_seen_after_dispatch", "carton", carton, {"carton": c["code"], "gone_at": gone.isoformat(), "seen_at": at.isoformat()}, 5.0,
                    {"product": str(c["product_id"]), "camera": str(camera)})
            _clip_for(tx, "carton_seen_after_dispatch", carton, camera, at)
    elif c["state"] in ("sealed", "open", "empty", "arriving"):
        tx.call("case_settled", "carton_not_seen", "carton", carton, "seen_again")


def _clip_for(tx: Tx, kind: str, subject: Any, camera: Any, at: dt.datetime) -> None:
    case = tx.value("""select id from wi."case" where kind = %s and subject_id = %s and state = 'open'""", (kind, subject))
    if tx.value("select 1 from wi.evidence_link where type = 'case' and id = %s", (case,)):
        return
    proof = tx.insert("evidence", {"kind": "clip", "camera_id": camera, "from_at": at - dt.timedelta(seconds=6), "to_at": at + dt.timedelta(seconds=6), "keep": True}, "id")["id"]
    tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, 'case', %s)", (proof, case))


# --- once a day --------------------------------------------------------------------------------------


def look_for_missing(tx: Tx, now: dt.datetime | None = None, most: int = 5) -> int:
    """Labels a camera used to read on most days and has not read for a while, although it was watching
    and nobody recorded a move."""
    now = now or now_utc()
    rows = tx.all(
        """with days as (select carton_id, camera_id, count(distinct at::date) n, max(at) last from wi.tag_sighting
                          where carton_id is not null and at > %(now)s - interval '30 days' group by 1, 2)
           select c.id, c.code, c.product_id, d.last, d.camera_id, c.pieces from days d join wi.carton_now c on c.id = d.carton_id
             join wi.camera_health h on h.camera_id = d.camera_id and h.status = 'ok'
            where c.state in ('sealed', 'open') and d.n >= 4 and c.seen_at = d.last and d.last < %(now)s - interval '3 days' and coalesce(c.zone_at, '-infinity') < d.last
              and coalesce(c.counted_at, '-infinity') < d.last
            order by c.pieces desc limit %(most)s""", {"now": now, "most": most})
    for r in rows:
        tx.call("case_open", "carton_not_seen", "carton", r["id"], {"carton": r["code"], "last": r["last"].isoformat(), "pieces": r["pieces"]}, 2.0, {"product": str(r["product_id"]), "camera": str(r["camera_id"])})
        tx.call("count_ask", r["product_id"], "carton", r["id"], None, "not_seen")
    return len(rows)


def plan_counts(tx: Tx, many: int = 3, now: dt.datetime | None = None, dice: random.Random | None = None) -> list[Any]:
    """Chooses a few things to count today: expensive, often handled, long not counted, or named in an
    open case. A little chance is mixed in, so nobody can know in advance what will be counted."""
    now, dice = now or now_utc(), dice or random.Random()
    waiting = tx.value("select count(*) from wi.stock_count where state = 'asked'")
    rows = tx.all(
        """select b.product_id, b.account::text, b.carton_id, b.pack_size, b.pieces, coalesce(b.pieces * c.piece_cost_paisa / 100, b.pieces * 50)::float8 worth,
                  coalesce(extract(epoch from %(now)s - k.at) / 86400, 60)::float8 days,
                  (select count(*) from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id where e.product_id = b.product_id and e.account = b.account
                      and e.carton_id is not distinct from b.carton_id and e.pack_size is not distinct from b.pack_size and t.at > coalesce(k.at, '-infinity'))::int moves,
                  (select count(*) from wi."case" x join wi.event_link l on l.type = 'case' and l.id = x.id join wi.event_link y on y.event_id = l.event_id and y.type = 'product' and y.id = b.product_id
                    where x.state = 'open')::int cases
             from wi.balance b join wi.product p on p.id = b.product_id and p.active
             left join wi.product_cost c on c.product_id = b.product_id
             left join lateral (select max(counted_at) at from wi.stock_count s where s.product_id = b.product_id and s.account = b.account and s.state in ('agreed', 'approved')
                                   and s.carton_id is not distinct from b.carton_id and s.pack_size is not distinct from b.pack_size) k on true
            where b.account in ('bulk', 'carton', 'loose') and b.pieces > 0
              and not exists (select 1 from wi.stock_count s where s.product_id = b.product_id and s.account = b.account and s.carton_id is not distinct from b.carton_id
                               and s.pack_size is not distinct from b.pack_size and (s.state in ('asked', 'counted') or s.created_at > %(now)s - interval '6 days'))""", {"now": now})

    def risk(r: Row) -> float:
        sealed = 0.4 if r["account"] == "carton" and r["moves"] <= 1 else 1.0  # a labelled carton nobody opened
        return math.log1p(r["worth"]) * (1 + 0.5 * min(r["moves"], 10) + 3 * min(r["cases"], 3)) * min(r["days"], 90) * sealed * dice.uniform(0.6, 1.4)

    chosen = sorted(rows, key=risk, reverse=True)[: max(0, many - waiting)]
    return [tx.call("count_ask", r["product_id"], r["account"], r["carton_id"], r["pack_size"], "chosen") for r in chosen]


def sweep(tx: Tx, now: dt.datetime | None = None, rules: Rules | None = None) -> int:
    """Safety net: movements whose turn never came, for example after a power cut."""
    rules = rules or rules_of(tx)
    now = now or now_utc()
    rows = tx.all("""select id from wi.movement where match_state = 'open' and ended_at < %s and ended_at > %s order by ended_at limit 500""",
                  (now - 2 * rules.grace, now - dt.timedelta(days=7)))
    for r in rows:
        match_movement(tx, r["id"], now, rules)
    return len(rows)
