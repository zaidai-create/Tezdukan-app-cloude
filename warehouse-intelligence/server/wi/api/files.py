"""Files: clips and pictures, printed labels, a photo of a label to read, and tables for Excel."""

from __future__ import annotations

import csv
import datetime as dt
import io
import re
import threading
from collections.abc import Callable, Iterable
from functools import lru_cache
from typing import Any, Literal

from fastapi import APIRouter, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from ..core import labels, reports
from ..core.clock import day_span, local, today
from ..core.tell import events
from ..db import Row
from .base import Answer, C, Call, Problem, being_counted, found, key_of
from .goods import what_is

router = APIRouter()

FOR_EVER = {"Cache-Control": "private, max-age=31536000, immutable"}


# --- clips and pictures ---------------------------------------------------------------------------------------


def _evidence(c: Call, key: str) -> Row:
    c.need("evidence.view", "review.answer")
    return found(c.db.one("""select e.id, e.kind::text as kind, e.state::text as state, e.path, e.mime, e.bytes, e.from_at, e.to_at, e.source, e.keep, e.detail, e.camera_id, c.name as camera, encode(e.sha256, 'hex') as sha256
                               from wi.evidence e left join wi.camera c on c.id = e.camera_id where e.id = %s""", (key_of(key),)))


@router.get("/api/evidence/{key}")
def evidence(c: C, key: str, save: bool = False) -> Response:
    e = _evidence(c, key)
    if e["state"] == "wanted":
        raise Problem("WI004", "This clip is not ready yet.")
    path = c.s.data / (e["path"] or "gone")
    if e["state"] != "ready" or not path.is_file():
        raise Problem("WI003", "This recording is not kept any more.")
    at = local(e["from_at"], c.site) if e["from_at"] else None
    name = f"{re.sub(r'[^A-Za-z0-9]+', '-', e['camera'] or 'picture').strip('-')}-{at:%Y-%m-%d-%H%M%S}{path.suffix}" if at else path.name
    return FileResponse(path, media_type=e["mime"], filename=name, content_disposition_type="attachment" if save else "inline", headers=FOR_EVER)


@router.get("/api/evidence/{key}/about")
def evidence_about(c: C, key: str) -> Answer:
    e = _evidence(c, key)
    e.pop("path")
    e["for"] = c.db.all("select type, id from wi.evidence_link where evidence_id = %s", (e["id"],))
    return Answer(e)


class Keep(BaseModel):
    keep: bool


@router.put("/api/evidence/{key}/keep")
def evidence_keep(c: C, key: str, given: Keep) -> Answer:
    """Kept recordings are never cleaned up. Letting one go again needs the right to close cases."""
    c.need("evidence.view" if given.keep else "case.resolve")
    e = _evidence(c, key)
    if e["keep"] != given.keep:
        action = "evidence.view" if given.keep else "case.resolve"
        with c.db.tx() as tx:
            tx.run("update wi.evidence set keep = %s where id = %s", (given.keep, e["id"]))
            tx.call("change_note", c.token, action, "thing_changed", "evidence", e["id"], {"what": "evidence", "name": e["camera"], "fields": {"keep": [e["keep"], given.keep]}}, {})
    return Answer({"keep": given.keep})


@router.get("/api/frame/{key}")
def frame(c: C, key: str) -> Response:
    c.need("evidence.view", "review.answer")
    f = found(c.db.one("select path from wi.frame where id = %s", (key_of(key),)))
    path = c.s.data / f["path"]
    if not path.is_file():
        raise Problem("WI003", "This recording is not kept any more.")
    return FileResponse(path, media_type="image/jpeg", headers=FOR_EVER)


# --- printing ----------------------------------------------------------------------------------------------------


def _pdf(data: bytes, name: str) -> Response:
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}.pdf"', "Cache-Control": "no-store"})


@router.get("/api/tag/{family}/{number}")
def tag(c: C, family: Literal["carton", "badge"], number: int) -> Response:
    """The square pattern the cameras read, exactly as it is printed, to be shown beside a carton or a person."""
    try:
        m = labels.tag_modules(labels.CARTON if family == "carton" else labels.BADGE, number)
    except ValueError:
        raise Problem("WI003", "This was not found.") from None
    side = m.shape[0]
    dark = "".join(f"M{x} {y}h1v1h-1z" for y in range(side) for x in range(side) if not m[y, x])
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 {side + 2} {side + 2}" shape-rendering="crispEdges"><path fill="#fff" d="M-1-1h{side + 2}v{side + 2}h-{side + 2}z"/><path d="{dark}"/></svg>'
    return Response(svg, media_type="image/svg+xml", headers=FOR_EVER)


@router.get("/api/labels")
def label_batches(c: C) -> Answer:
    c.need("catalogue.manage")
    return Answer(c.db.all("""select l.batch, min(l.code) as first, max(l.code) as last, count(*)::int as count, count(l.used_at)::int as used, min(l.printed_at) as at, max(p.name) as who from wi.label l left join wi.person p on p.id = l.printed_by
                                group by l.batch order by at desc limit 60"""))


@router.get("/api/print/labels/{what}")
def print_labels(c: C, what: str, sheet: Literal["a4_8", "a4_4", "roll_100x75", "roll_100x100"] = "a4_8") -> Response:
    """A whole batch, or one label again (by its number) when the first one was torn."""
    c.need("catalogue.manage")
    one = c.db.all("select code, tag from wi.label where code = wi.label_clean(%s) and void_at is null", (what,))
    rows = one or c.db.all("select code, tag from wi.label where batch = %s and void_at is null order by code", (key_of(what),))
    found(rows[0] if rows else None)
    return _pdf(labels.carton_labels([(r["code"], r["tag"]) for r in rows], c.site["name"], sheet), f"labels-{rows[0]['code']}")


@router.get("/api/print/badges")
def print_badges(c: C, person: str | None = None) -> Response:
    c.need("people.manage")
    rows = c.db.all("select name, badge_tag from wi.person where badge_tag is not null and active and (%s::uuid is null or id = %s) order by name", (person and key_of(person),) * 2)
    found(rows[0] if rows else None)
    return _pdf(labels.badges([(r["name"], r["badge_tag"]) for r in rows], c.site["name"]), "badges")


@router.get("/api/print/signs")
def print_signs(c: C, place: str | None = None) -> Response:
    c.need("settings.manage", "camera.manage")
    rows = c.db.all("select name, place_tag from wi.zone where place_tag is not null and active and (%s::uuid is null or id = %s) order by name", (place and key_of(place),) * 2)
    found(rows[0] if rows else None)
    return _pdf(labels.place_signs([(r["name"], r["place_tag"]) for r in rows], c.site["name"]), "signs")


# --- reading a photo of a label --------------------------------------------------------------------------------------

_reading = threading.Lock()


@lru_cache(maxsize=1)
def _reader() -> Any:
    from ..vision.tags import TagReader

    return TagReader()


def _tags(gray: Any) -> list[Any]:
    with _reading:  # the library works on one picture at a time
        return _reader()(gray)


@router.post("/api/scan")
def scan(c: C, file: UploadFile, looking: bool = False) -> Answer:
    """What a phone's camera sees. Read here and not on the phone: that works in every browser, and the large
    square pattern is read too, from farther away than the bars. While it is still `looking`, a picture without
    a label is no mistake."""
    import cv2
    import numpy as np
    import zxingcpp

    from ..vision.tags import CARTON

    data = file.file.read(15_000_001)
    gray = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE) if 0 < len(data) <= 15_000_000 else None
    if gray is None:
        raise Problem("WI005", "Please send a PDF or a photo (JPG or PNG).")
    if (most := max(gray.shape)) > 2400:
        gray = cv2.resize(gray, None, fx=2400 / most, fy=2400 / most, interpolation=cv2.INTER_AREA)
    seen = [what_is(c.db, b.text) for b in zxingcpp.read_barcodes(gray) if b.text]
    if not any(s["type"] != "unknown" for s in seen):
        for t in sorted(_tags(gray), key=lambda t: -t.size):
            text = _tag_text(c, t.number) if t.family == CARTON else f"P-{t.number}"
            if text:
                seen.insert(0, what_is(c.db, text))
    best = next((s for s in seen if s["type"] != "unknown"), seen[0] if seen else None)
    if looking and (best is None or best["type"] == "unknown"):
        return Answer({"type": "nothing"})
    if best is None:
        raise Problem("WI003", "Nothing was recognised. Hold the label straight and closer.")
    return Answer(best)


def _tag_text(c: Call, number: int) -> str | None:
    """The carton that wears this tag now, or the unused label with it."""
    return c.db.value("select code from wi.carton where tag = %s and state in ('arriving', 'sealed', 'open') limit 1", (number,)) or c.db.value(
        "select code from wi.label where tag = %s and used_at is null and void_at is null order by printed_at desc limit 1", (number,))


# --- tables for Excel -----------------------------------------------------------------------------------------------------


def _cell(value: Any, site: Row) -> Any:
    if isinstance(value, dt.datetime):
        return f"{local(value, site):%Y-%m-%d %H:%M:%S}"
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value  # a name that starts like this would run as a formula in Excel
    return "" if value is None else value


def _csv(c: Call, name: str, columns: Iterable[tuple[str, str | Callable[[Row], Any]]], rows: Iterable[Row]) -> Response:
    out = io.StringIO()
    writer = csv.writer(out)
    columns = list(columns)
    writer.writerow([title for title, _ in columns])
    for r in rows:
        writer.writerow([_cell(k(r) if callable(k) else r.get(k), c.site) for _, k in columns])
    # Excel needs the mark at the start to read Urdu names correctly.
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}.csv"', "Cache-Control": "no-store"})


def _rs(key: str) -> Callable[[Row], Any]:
    return lambda r: None if r.get(key) is None else f"{r[key] / 100:.2f}"


@router.get("/api/export/{what}")
def export(c: C, what: str, first: dt.date | None = None, last: dt.date | None = None) -> Response:
    db, now = c.db, today(c.site)
    last = last or now
    first = first or last - dt.timedelta(days=30)
    a, b = day_span(first, c.site)[0], day_span(last, c.site)[1]
    span = f"{first}-{last}"
    if what == "stock":
        c.need("stock.view")
        money = c.may("finance.view")
        blind = being_counted(c)
        rows = [r for r in reports.stock(db, "true", (), 100_000) if str(r["product_id"]) not in blind]
        return _csv(c, f"stock-{now}", [("Product", "name"), ("Brand", "brand"), ("Group", "category"), ("Pieces in a carton", "pieces_per_carton"), ("Pieces in stock", "pieces"), ("Cartons without label", "bulk_cartons"),
                                        ("Labelled cartons", "labelled_cartons"), ("Open cartons", "open_cartons"), ("Loose pieces", "loose_pieces"), ("Damaged pieces", "damaged_pieces"), ("Left the warehouse in 28 days", "used_pieces"),
                                        ("Lasts days", "days_left"), *([("Cost of a piece, Rs", _rs("piece_cost_paisa")), ("Value, Rs", _rs("value_paisa"))] if money else [])], rows)
    if what == "cartons":
        c.need("stock.view")
        return _csv(c, f"cartons-{now}", [("Carton", "code"), ("Product", "product_name"), ("Brand", "brand"), ("State", "state"), ("Size", "pack_size"), ("Pieces", "pieces"), ("Place", "place_name"), ("Known since", "place_at"), ("Known from", "place_from")],
                    db.all("select *, state::text as state from wi.carton_now where state in ('arriving', 'sealed', 'open') and product_id <> all(%s::uuid[]) order by code", (list(being_counted(c)),)))
    if what == "ledger":
        c.need("finance.view")
        rows = db.all("""select t.id, t.at, t.kind::text as kind, p.name as product, p.brand, e.account::text as account, n.code as carton, e.pack_size, e.pieces, w.name as by, z.action, t.reverses, t.note
                           from wi.ledger_entry e join wi.ledger_tx t on t.id = e.tx_id join wi.product p on p.id = e.product_id left join wi.carton n on n.id = e.carton_id
                           join wi.authorisation z on z.id = t.authorisation_id join wi.person w on w.id = z.person_id where t.at >= %s and t.at < %s order by t.id, e.id""", (a, b))
        return _csv(c, f"stock-book-{span}", [("Entry", "id"), ("Time", "at"), ("Kind", "kind"), ("Product", "product"), ("Brand", "brand"), ("Account", "account"), ("Carton", "carton"), ("Size", "pack_size"), ("Pieces", "pieces"), ("Approved by", "by"), ("Right used", "action"), ("Undoes entry", "reverses"), ("Note", "note")], rows)
    if what == "bills":
        c.need("finance.view")
        return _csv(c, f"bills-{span}", [("Bill", "code"), ("Number", "number"), ("Supplier", "supplier"), ("Date", "invoice_date"), ("Arrived", "created_at"), ("Total, Rs", _rs("total_paisa")), ("Paid, Rs", _rs("paid_paisa")), ("State", "status"), ("Lines", "lines"), ("Cartons", "cartons")],
                    reports.bills(db, "i.created_at >= %s and i.created_at < %s", (a, b), 100_000))
    if what == "payments":
        c.need("finance.view")
        return _csv(c, f"payments-{span}", [("Date", "paid_on"), ("Supplier", "supplier"), ("Bill", "bill"), ("Amount, Rs", _rs("amount_paisa")), ("How", "method"), ("Reference", "reference"), ("Entered by", "by"), ("Entered at", "created_at")],
                    db.all("""select y.*, s.name as supplier, coalesce(i.number, i.code) as bill, p.name as by from wi.payment y join wi.supplier s on s.id = y.supplier_id left join wi.invoice i on i.id = y.invoice_id join wi.person p on p.id = y.created_by
                                where y.paid_on between %s and %s order by y.paid_on, y.created_at""", (first, last)))
    if what == "suppliers":
        c.need("finance.view")
        return _csv(c, f"suppliers-{now}", [("Supplier", "name"), ("Bills", "bills"), ("Billed, Rs", _rs("billed_paisa")), ("Paid, Rs", _rs("paid_paisa")), ("Short or damaged, Rs", _rs("claim_paisa")), ("Owed, Rs", _rs("owed_paisa"))], db.all("select * from wi.supplier_account order by name"))
    if what == "movements":
        c.need("evidence.view")
        rows = db.all("""select m.started_at, m.direction::text as direction, m.cartons, round(m.score::numeric, 2) as score, m.verdict::text as verdict, m.match_state, m.match_type, a.name as from_place, z.name as to_place, t.code as carton, p.name as person,
                                (select string_agg(c.name, ', ' order by v.score desc) from wi.movement_view v join wi.camera c on c.id = v.camera_id where v.movement_id = m.id) as cameras
                           from wi.movement m left join wi.zone a on a.id = m.from_zone_id left join wi.zone z on z.id = m.to_zone_id left join wi.carton t on t.id = m.carton_id left join wi.person p on p.id = m.person_id
                          where m.started_at >= %s and m.started_at < %s order by m.started_at""", (a, b))
        return _csv(c, f"seen-by-cameras-{span}", [("Time", "started_at"), ("Direction", "direction"), ("Cartons", "cartons"), ("Score", "score"), ("Answer", "verdict"), ("Record", "match_state"), ("Kind of record", "match_type"), ("From", "from_place"), ("To", "to_place"),
                                                   ("Carton", "carton"), ("Person (badge)", "person"), ("Cameras", "cameras")], rows)
    if what == "book":
        # With its seals: whoever holds an older copy can compare that nothing was changed since.
        c.need("settings.manage")
        rows = events(db, "e.at >= %s and e.at < %s", (a, b), c.lang, c.zone, 200_000, oldest_first=True)
        seals = {r["id"]: r["hash"] for r in db.all("select id, encode(hash, 'hex') as hash from wi.event where at >= %s and at < %s", (a, b))}
        return _csv(c, f"book-{span}", [("Number", "id"), ("Time", "at"), ("What happened", "text"), ("Kind", "kind"), ("Made by", "actor"), ("Person", "who"), ("Seal", lambda r: seals.get(r["id"]))], rows)
    raise Problem("WI003", "This was not found.")
