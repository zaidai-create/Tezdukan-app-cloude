"""What is happening, what needs a person, and what happened: the reading side of the owner's screens."""

from __future__ import annotations

import datetime as dt
from typing import Annotated, Any

from fastapi import APIRouter, Query
from pydantic import BaseModel, StringConstraints

from ..assistant.talk import reply
from ..core import notify, proof, reports, search
from ..core.clock import day_span, is_open, local, today
from ..core.tell import cases, events, question_text
from ..core.when import Span
from ..core.wording import NOTICES, fill
from ..db import Row
from ..learning import ask
from .base import Answer, C, P, Problem, being_counted, found, key_of

router = APIRouter()

PAPER = ("invoice_check", "invoice_duplicate")


# --- now -------------------------------------------------------------------------------------------------


@router.get("/api/now")
def now(c: C) -> Answer:
    """The first screen: is everything all right, what is going on, and what has to be decided."""
    db, site = c.db, c.site
    at = dt.datetime.now(dt.UTC)
    day = today(site, at)
    a, b = day_span(day, site)
    out: Row = {
        "at": at, "day": day, "open": is_open(at, site), "here": db.all("select p.id, p.name, s.started_at from wi.shift s join wi.person p on p.id = s.person_id where s.ended_at is null order by s.started_at"),
        "cameras": db.all("""select c.id, c.name, c.is_gate, h.status::text as status, h.since from wi.camera c join wi.camera_state h on h.camera_id = c.id where c.enabled order by c.is_gate desc, c.name"""),
    }
    if c.may("stock.view"):
        out["gate"] = db.one("select * from wi.gate_day(%s)", (day,))
        out["in"] = [_short(r) for r in reports.deliveries(db, a, b)] + [_short(r) for r in reports.deliveries(db, a - dt.timedelta(days=30), a) if r["state"] in ("open", "counted")]
        out["out"] = [_short(r) for r in reports.dispatches(db, a, b)] + [_short(r) for r in reports.dispatches(db, a - dt.timedelta(days=30), a) if r["state"] in ("authorised", "loading", "draft")]
        have = reports.stock_at(db, b)
        if blind := being_counted(c):  # the sum of everything would give the hidden number away
            have["pieces"] = db.value("select coalesce(sum(pieces), 0)::int from wi.stock where active and product_id <> all(%s::uuid[])", (list(blind),))
        out["stock"] = {**have, "low": len(reports.low_stock(db))} if c.may("finance.view") else {"pieces": have["pieces"], "low": len(reports.low_stock(db))}
    if c.may("evidence.view"):
        out["inside"] = reports._inside(db, a, b)
        out["feed"] = search.timeline(db, [], Span(a, b, "day"), c.lang, site, 24)
        out["pulse"] = pulse(db, a, b)
    first, n = todo_items(c, 6), todo_count(c)
    out["todo"], out["waiting"] = first[:4], {"todo": n, "questions": questions_waiting(c)}
    return Answer(out)


def _short(r: Row) -> Row:
    return {k: r.get(k) for k in ("id", "code", "state", "supplier", "customer", "vehicle", "cartons", "pieces", "differences", "opened_at", "created_at") if k in r}


def pulse(db: Any, a: dt.datetime, b: dt.datetime) -> list[Row]:
    """The day in quarters of an hour: what the cameras saw move and what people wrote down."""
    return db.all(
        """select g as at, (select coalesce(sum(cartons), 0) from wi.movement m where m.verdict in ('yes', 'auto_yes', 'pending', 'unsure') and m.direction = 'in' and m.started_at >= g and m.started_at < g + interval '15 minutes')::int as seen_in,
                  (select coalesce(sum(cartons), 0) from wi.movement m where m.verdict in ('yes', 'auto_yes', 'pending', 'unsure') and m.direction = 'out' and m.started_at >= g and m.started_at < g + interval '15 minutes')::int as seen_out,
                  (select coalesce(sum(cartons), 0) from wi.movement m where m.verdict in ('yes', 'auto_yes', 'pending', 'unsure') and m.direction = 'inside' and m.started_at >= g and m.started_at < g + interval '15 minutes')::int as seen_inside,
                  (select count(*) from wi.event e where e.person_id is not null and e.kind <> 'signed_in' and e.at >= g and e.at < g + interval '15 minutes')::int as records
             from generate_series(%s::timestamptz, %s::timestamptz - interval '15 minutes', interval '15 minutes') g where g <= now()""", (a, b))


# --- everything that waits for a person ----------------------------------------------------------------------


def _my_cases(c: Any) -> tuple[str, list[Any]]:
    """The open cases this person can do something about."""
    if c.may("case.resolve") and c.may("invoice.check"):
        return "k.state = 'open'", []
    return "k.state = 'open' and k.kind = any(%s)" if c.may("invoice.check") else "k.state = 'open' and k.kind <> all(%s)", [list(PAPER)]


def todo_count(c: Any) -> int:
    where, params = _my_cases(c)
    return sum((
        c.db.value(f'select count(*) from wi."case" k where {where}', params) if c.may("case.resolve") or c.may("invoice.check") else 0,
        c.db.value("select count(*) from wi.dispatch where state = 'draft'") if c.may("dispatch.authorise") else 0,
        c.db.value("select count(*) from wi.receiving where state = 'counted'") if c.may("receiving.verify") else 0,
    ))


def todo_items(c: Any, most: int = 200) -> list[Row]:
    db, lang = c.db, c.lang
    out: list[Row] = []
    if c.may("case.resolve") or c.may("invoice.check"):
        where, params = _my_cases(c)
        for k in cases(db, where, params, lang, c.zone, most):
            out.append({"type": "case", "id": k["id"], "kind": k["kind"], "weight": k["weight"], "at": k["opened_at"], "title": k["title"], "text": k["text"], "proof": k["proof"], "choices": k["choices"],
                        "link": f"/bills/{k['subject']['id']}" if k["kind"] in PAPER else f"/check/{k['id']}"})
    if c.may("dispatch.authorise"):
        for d in db.all("""select d.id, d.code, d.created_at, d.vehicle, p.name as who, u.name as customer from wi.dispatch d join wi.person p on p.id = d.created_by left join wi.customer u on u.id = d.customer_id
                            where d.state = 'draft' order by d.created_at"""):
            out.append({"type": "dispatch", "id": d["id"], "kind": "approve", "weight": 5.5, "at": d["created_at"], "title": fill(NOTICES["approve_dispatch"], lang, d), "text": " · ".join(filter(None, (d["customer"], d["vehicle"]))), "link": f"/out/{d['id']}"})
    if c.may("receiving.verify"):
        for r in db.all("""select r.id, r.code, r.counted_at, r.vehicle, p.name as who, s.name as supplier from wi.receiving r left join wi.person p on p.id = r.counted_by left join wi.supplier s on s.id = r.supplier_id
                            where r.state = 'counted' order by r.counted_at"""):
            out.append({"type": "delivery", "id": r["id"], "kind": "verify", "weight": 4.5, "at": r["counted_at"], "title": fill(NOTICES["verify_delivery"], lang, r), "text": " · ".join(filter(None, (r["supplier"], r["vehicle"]))), "link": f"/in/{r['id']}"})
    return sorted(out, key=lambda x: (-x["weight"], x["at"]))


def questions_waiting(c: Any) -> int:
    return c.db.value("select count(*) from wi.question where answer is null and withdrawn_at is null and expires_at > now()") if c.may("review.answer") else 0


@router.get("/api/todo")
def todo(c: C) -> Answer:
    return Answer({"items": todo_items(c), "n": todo_count(c), "questions": questions_waiting(c)})


# --- questions -----------------------------------------------------------------------------------------------


def question_views(c: Any, rows: list[Row]) -> list[Row]:
    db, by = c.db, {k: [r["subject_id"] for r in rows if r["kind"] == k] for k in ("is_movement", "boxes_right", "is_product")}
    seen = {str(m["id"]): m for m in search.movements_by_id(db, by["is_movement"], c.lang, c.site)} if by["is_movement"] else {}
    frames = {str(f["id"]): f for f in db.all("select f.id, f.camera_id, c.name as camera, f.at, f.width, f.height, f.boxes, f.region from wi.frame f left join wi.camera c on c.id = f.camera_id where f.id = any(%s)", (by["boxes_right"],))} if by["boxes_right"] else {}
    photos = {str(p["id"]): p for p in db.all("select id, evidence_id, carton_id from wi.product_photo where id = any(%s)", (by["is_product"],))} if by["is_product"] else {}
    names = {str(p["id"]): p["name"] for p in db.all("select id, name || coalesce(' ' || brand, '') as name from wi.product where id = any(%s)", ([r["data"]["product"] for r in rows if r["kind"] == "is_product"],))} if by["is_product"] else {}
    out = []
    for r in rows:
        key = str(r["subject_id"])
        product = names.get(str((r["data"] or {}).get("product"))) if r["kind"] == "is_product" else None
        out.append({"id": r["id"], "kind": r["kind"], "reason": r["reason"], "score": r["model_score"], "at": r["created_at"], "text": question_text(r, c.lang, product), "answer": r.get("answer"),
                    "movement": seen.get(key), "frame": frames.get(key), "photo": photos.get(key), "product": product})
    return [q for q in out if q["movement"] or q["frame"] or q["photo"]]


@router.get("/api/questions")
def questions(c: C, limit: Annotated[int, Query(ge=1, le=60)] = 12) -> Answer:
    c.need("review.answer")
    rows = c.db.all("select * from wi.question where answer is null and withdrawn_at is null and expires_at > now() order by priority desc, created_at limit %s", (limit,))
    given = c.db.one("""select count(*) filter (where answered_at > now() - interval '30 days')::int as month, count(*)::int as total from wi.question where answer is not null""")
    return Answer({"waiting": questions_waiting(c), "questions": question_views(c, rows), "answered": given})


@router.get("/api/movement/{key}/alike")
def alike(c: C, key: str) -> Answer:
    """Unanswered movements that look like this one. Each needs its own tap: an answer is never copied."""
    c.need("review.answer")
    with c.db.tx() as tx:
        near = {str(m["id"]): m["alike"] for m in ask.similar(tx, key_of(key))}
    rows = search.movements_by_id(c.db, list(near), c.lang, c.site) if near else []
    return Answer(sorted(({**m, "alike": round(near[str(m["id"])], 3)} for m in rows), key=lambda m: -m["alike"]))


# --- cases ------------------------------------------------------------------------------------------------------


@router.get("/api/cases")
def case_list(c: C, page: P, state: str = "open", kind: str | None = None) -> Answer:
    c.need("case.resolve")
    where, params = ["k.state::text = %s"], [state]
    if kind:
        where.append("k.kind = %s")
        params.append(kind)
    if page.before:
        where.append("k.opened_at < %s::timestamptz")
        params.append(page.before)
    return Answer(cases(c.db, " and ".join(where), params, c.lang, c.zone, page.limit))


@router.get("/api/case/{key}")
def case_one(c: C, key: str) -> Answer:
    """One open point with everything that may explain it, side by side."""
    c.need("case.resolve", "invoice.check")
    rows = cases(c.db, "k.id = %s", (key_of(key),), c.lang, c.zone, 1)
    k = found(rows[0] if rows else None)
    if not c.may("case.resolve") and k["kind"] not in PAPER:
        raise Problem("WI002", "You are not allowed to do this.")
    db, at = c.db, k["opened_at"]
    ids = [r["id"] for r in db.all("select id from wi.movement where match_type = 'case' and match_id = %s order by started_at", (k["id"],))]
    k["movements"] = search.movements_by_id(db, ids, c.lang, c.site) if ids else []
    k["events"] = events(db, "exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = 'case' and l.id = %s)", (k["id"],), c.lang, c.zone, 50, oldest_first=True)
    subject = k["subject"]
    if k["kind"] == "delivery_difference":
        k["compare"] = compare_bill(db, subject["id"])
    elif subject["type"] == "dispatch":
        k["compare"] = compare_dispatch(db, subject["id"])
    elif subject["type"] == "count":
        k["count"] = db.one("select n.*, p.name || coalesce(' ' || p.brand, '') as product, t.code as carton, w.name as counted_by_name from wi.stock_count n join wi.product p on p.id = n.product_id left join wi.carton t on t.id = n.carton_id left join wi.person w on w.id = n.counted_by where n.id = %s", (subject["id"],))
    elif subject["type"] == "carton":
        k["carton"] = search.carton_story(db, str(subject["id"]), c.lang)
    elif subject["type"] == "camera":
        k["gaps"] = db.all("select status::text as status, from_at, to_at from wi.camera_gap where camera_id = %s order by from_at desc limit 20", (subject["id"],))
    if k["kind"] in ("out_without_dispatch", "in_without_delivery", "opening_without_record", "gate_difference"):
        k["near"] = near_records(c, at)
    return Answer(k)


def near_records(c: Any, at: dt.datetime, hours: float = 3) -> Row:
    """Deliveries and dispatches around that time: often the record exists, it was only made later."""
    a, b = at - dt.timedelta(hours=hours), at + dt.timedelta(hours=hours)
    return {"deliveries": [_short(r) for r in reports.deliveries(c.db, a, b)], "dispatches": [_short(r) for r in reports.dispatches(c.db, a, b)]}


def compare_bill(db: Any, invoice: Any, include: Any = None) -> list[Row]:
    return db.all("""select x.*, p.name || coalesce(' ' || p.brand, '') as product from wi.invoice_compare(%s, %s) x join wi.product p on p.id = x.product_id order by abs(x.difference) desc, product""", (invoice, include))


def compare_dispatch(db: Any, dispatch: Any) -> list[Row]:
    return db.all("""select x.*, p.name || coalesce(' ' || p.brand, '') as product, p.label_cartons from wi.dispatch_compare(%s) x join wi.product p on p.id = x.product_id order by abs(x.difference) desc, product""", (dispatch,))


# --- movements and records ----------------------------------------------------------------------------------------


@router.get("/api/movements")
def movement_list(c: C, page: P, day: dt.date | None = None, state: str | None = None, direction: str | None = None) -> Answer:
    c.need("evidence.view")
    where, params = ["true"], []
    if day:
        where.append("m.started_at >= %s and m.started_at < %s")
        params += day_span(day, c.site)
    if page.before:
        where.append("m.started_at < %s::timestamptz")
        params.append(page.before)
    if direction in ("in", "out", "inside"):
        where.append("m.direction::text = %s")
        params.append(direction)
    where.append({"unmatched": "m.match_state = 'unmatched'", "unsure": "m.verdict in ('pending', 'unsure')", "no": "m.verdict in ('no', 'auto_no')"}.get(state or "", "m.verdict not in ('no', 'auto_no')"))
    ids = [r["id"] for r in c.db.all(f"select id from wi.movement m where {' and '.join(where)} order by started_at desc limit %s", [*params, page.limit])]
    return Answer(search.movements_by_id(c.db, ids, c.lang, c.site) if ids else [])


@router.get("/api/movement/{key}")
def movement_one(c: C, key: str) -> Answer:
    c.need("evidence.view")
    rows = search.movements_by_id(c.db, [key_of(key)], c.lang, c.site)
    m = found(rows[0] if rows else None)
    db = c.db
    if m["match_type"] in ("receiving", "dispatch") and m["match_id"]:
        m["match"] = db.one(f"select id, code from wi.{m['match_type']} where id = %s", (m["match_id"],))
    m["events"] = events(db, "e.subject_type = 'movement' and e.subject_id = %s", (m["id"],), c.lang, c.zone, 40, oldest_first=True)
    m["question"] = db.one("select id, reason, answer, answered_at, answered_via from wi.question where kind = 'is_movement' and subject_id = %s order by created_at desc limit 1", (m["id"],))
    m["model"] = db.one("select o.version, o.origin from wi.movement m join wi.model o on o.id = m.model_id where m.id = %s", (m["id"],))
    if c.may("case.resolve") and m["match_state"] in ("open", "unmatched"):
        m["near"] = near_records(c, m["at"])
    return Answer(m)


@router.get("/api/events")
def event_list(c: C, page: P, thing: str | None = None, person: str | None = None, day: dt.date | None = None) -> Answer:
    """The book of the warehouse, page by page. Nothing in it can be changed later."""
    c.need("evidence.view")
    where, params = ["e.kind <> 'signed_in'"], []
    if thing:
        kind, _, key = thing.partition(":")
        where.append("(e.subject_type = %s and e.subject_id = %s or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = %s and l.id = %s))")
        params += [kind, key_of(key), kind, key_of(key)]
    if person:
        where.append("e.person_id = %s")
        params.append(key_of(person))
    if day:
        where.append("e.at >= %s and e.at < %s")
        params += day_span(day, c.site)
    if page.before:
        if not page.before.isdigit():
            raise Problem("WI005", "Something is missing or wrong in what was entered.")
        where.append("e.id < %s")
        params.append(int(page.before))
    return Answer(events(c.db, " and ".join(where), params, c.lang, c.zone, page.limit))


@router.get("/api/search")
def find(c: C, q: Annotated[str, Query(min_length=1, max_length=200)]) -> Answer:
    c.need("evidence.view")
    return Answer(search.search(c.db, q, c.lang))


@router.get("/api/replay/{day}")
def replay(c: C, day: dt.date) -> Answer:
    """One day to be played back on the plan of the hall: who was where (without names), and what moved."""
    c.need("evidence.view")
    a, b = day_span(day, c.site)
    db = c.db
    return Answer({
        "from": a, "to": min(b, dt.datetime.now(dt.UTC)),
        "moves": db.all("""select id, started_at as at, ended_at as end, direction::text as direction, from_zone_id as from_zone, to_zone_id as to_zone, cartons, verdict::text as verdict, match_state from wi.movement
                            where started_at >= %s and started_at < %s and verdict not in ('no', 'auto_no') order by started_at limit 4000""", (a, b)),
        "people": db.all("select zone_id as zone, from_at as at, to_at as end, people from wi.presence where from_at < %s and to_at > %s and zone_id is not null order by from_at limit 8000", (b, a)),
        "records": events(db, "e.at >= %s and e.at < %s and e.person_id is not null and e.kind not in ('signed_in', 'question_answered', 'movement_answered', 'boxes_corrected')", (a, b), c.lang, c.zone, 1500, oldest_first=True),
        "blind": db.all("select camera_id as camera, from_at as at, coalesce(to_at, now()) as end, status::text as status from wi.camera_gap where from_at < %s and coalesce(to_at, now()) > %s", (b, a)),
    })


# --- the assistant -------------------------------------------------------------------------------------------------


class Question(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


@router.post("/api/ask")
def assistant(c: C, given: Question) -> Answer:
    """Answers from the records of this warehouse, and only what this person may see."""
    return Answer(reply(c.db, c.s, c.person, given.text, lang=c.lang).view())


# --- notices ---------------------------------------------------------------------------------------------------------


@router.get("/api/notices")
def notices(c: C) -> Answer:
    return Answer(notify.inbox(c.db, c.id, c.lang))


@router.post("/api/notices/read")
def notices_read(c: C) -> Answer:
    return Answer(c.db.run("update wi.notification set read_at = now() where person_id = %s and read_at is null", (c.id,)))


# --- the proof for a moment --------------------------------------------------------------------------------------------


class Cut(BaseModel):
    camera: Annotated[str, StringConstraints(pattern=r"^[0-9a-f-]{36}$")]
    start: dt.datetime
    end: dt.datetime
    type: Annotated[str, StringConstraints(pattern=r"^(case|carton|receiving|dispatch|movement|invoice)$")] | None = None
    id: Annotated[str, StringConstraints(pattern=r"^[0-9a-f-]{36}$")] | None = None


@router.post("/api/evidence")
def cut(c: C, given: Cut) -> Answer:
    """Any moment of any camera, cut from the last minutes kept here or fetched from the recorder."""
    c.need("evidence.view")
    a, b = (t if t.tzinfo else t.replace(tzinfo=local(dt.datetime.now(dt.UTC), c.site).tzinfo) for t in (given.start, given.end))
    if not (a < b <= dt.datetime.now(dt.UTC) + dt.timedelta(seconds=5) and b - a <= dt.timedelta(minutes=10)):
        raise Problem("WI005", "Choose a time in the past, up to ten minutes long.")
    found(c.db.one("select id from wi.camera where id = %s", (given.camera,)))
    with c.db.tx() as tx:
        key = proof.want_clip(tx, given.camera, a, b, [(given.type, given.id)] if given.type and given.id else [])
    return Answer(c.db.one("select id, state::text as state, from_at, to_at from wi.evidence where id = %s", (key,)))
