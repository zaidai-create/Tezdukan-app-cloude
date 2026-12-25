"""Bills next to their paper, suppliers, and what is owed to them."""

from __future__ import annotations

import datetime as dt
from typing import Annotated, Literal

from fastapi import APIRouter, Form, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from ..core import reports
from ..core.tell import events
from ..core.wording import BILL_REASONS, fill, rupees
from ..db import Row
from ..documents import intake, products
from ..documents.read import NotReadable, preview
from .base import Answer, C, Call, P, Problem, found, key_of
from .do import Id, Pack
from .look import compare_bill

router = APIRouter()

SHOW = {
    "check": "i.status = 'check'", "waiting": "i.status = 'waiting_for_goods'", "difference": "i.status = 'difference'", "matched": "i.status = 'matched'", "cancelled": "i.status = 'cancelled'",
    "unpaid": "i.state = 'confirmed' and i.total_paisa > i.paid_paisa", "all": "i.status <> 'cancelled'",
}


@router.get("/api/bills")
def bills(c: C, page: P, show: str = "all", supplier: str | None = None, q: str | None = None) -> Answer:
    c.need("invoice.check", "finance.view")
    where, params = [SHOW.get(show, SHOW["all"])], []
    if supplier:
        where.append("i.supplier_id = %s")
        params.append(key_of(supplier))
    if q:
        where.append("(i.number ilike %s or i.code ilike %s or i.supplier_name ilike %s or exists (select 1 from wi.invoice_line l where l.invoice_id = i.id and l.description ilike %s))")
        params += [f"%{q.strip()}%"] * 4
    if page.before:
        where.append("i.created_at < %s::timestamptz")
        params.append(page.before)
    rows = reports.bills(c.db, " and ".join(where), params, page.limit)
    out: Row = {"bills": rows if c.may("finance.view") else [{k: v for k, v in r.items() if k != "paid_paisa"} for r in rows]}
    if not page.before:
        out["n"] = c.db.one("select " + ", ".join(f"count(*) filter (where {sql})::int as {name}" for name, sql in SHOW.items()) + " from wi.invoice_status i")
        # Papers that did not become a bill: still being read, not readable, or something else.
        out["papers"] = c.db.all("""select d.id, d.state::text as state, d.source::text as source, d.mime, d.file_name, d.sender_name, d.caption, d.error, d.received_at from wi.document d
                                     where d.state in ('new', 'failed', 'not_invoice') and not exists (select 1 from wi.invoice i where i.document_id = d.id) and d.received_at > now() - interval '30 days' order by d.received_at desc limit 60""")
    return Answer(out)


@router.get("/api/bill/{key}")
def bill(c: C, key: str) -> Answer:
    return Answer(_bill(c, key_of(key)))


def _bill(c: Call, key: str) -> Row:
    c.need("invoice.check", "finance.view")
    db = c.db
    i = found(db.one("""select i.*, i.document_source::text as document_source, i.state::text as state from wi.invoice_status i where i.id = %s""", (key,)))
    lines = db.all("""select l.*, p.name || coalesce(' ' || p.brand, '') as product, p.pieces_per_carton, round(wi.line_piece_cost(l)) as piece_cost_paisa from wi.invoice_line l left join wi.product p on p.id = l.product_id where l.invoice_id = %s order by l.pos""", (key,))
    unsure = [x for x in lines if i["state"] == "check" and x["product_from"] != "learned" and x["product_from"] != "person"]
    for x, likely in zip(unsure, products.suggestions(db, [x["description"] or x["raw_text"] or "" for x in unsure]), strict=True):
        x["likely"] = likely
    paper = db.one("""select id, mime, coalesce(pages, 1) as pages, source::text as source, sender_name, sender_phone, caption, file_name, received_at, reader, state::text as state from wi.document where id = %s""", (i["document_id"],)) if i["document_id"] else None
    twin = db.one("select id, code, number, state::text as state, total_paisa, created_at from wi.invoice where id = %s", (i["duplicate_of"],)) if i["duplicate_of"] else None
    out: Row = {
        **{k: i[k] for k in ("id", "code", "number", "supplier_id", "invoice_date", "due_date", "subtotal_paisa", "discount_paisa", "tax_paisa", "other_paisa", "total_paisa", "state", "status", "confidence", "confirmed_at", "created_at")},
        "supplier": i["supplier_name"], "lines": lines, "paper": paper, "twin": twin,
        "checks": [{**x, "text": fill(BILL_REASONS[x["code"]], c.lang, {k: rupees(v) if k in ("found", "written") else v for k, v in (x.get("detail") or {}).items()})} for x in i["checks"] if x["code"] in BILL_REASONS],
        "deliveries": db.all("select id, code, state::text as state, opened_at, verified_at from wi.receiving where invoice_id = %s and state <> 'cancelled' order by opened_at", (key,)),
        "case": db.one("""select id, kind from wi."case" where subject_type = 'invoice' and subject_id = %s and state = 'open' order by weight desc limit 1""", (key,)),
        "events": events(db, "e.subject_type = 'invoice' and e.subject_id = %s or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = 'invoice' and l.id = %s)", (key, key), c.lang, c.zone, 60),
    }
    if out["deliveries"]:
        out["compare"] = compare_bill(db, key)
    if c.may("finance.view"):
        out["paid_paisa"] = i["paid_paisa"]
        out["payments"] = db.all("select y.id, y.amount_paisa, y.paid_on, y.method, y.reference, y.reverses, p.name as by, exists (select 1 from wi.payment z where z.reverses = y.id) as undone from wi.payment y join wi.person p on p.id = y.created_by where y.invoice_id = %s order by y.created_at", (key,))
    return out


Paisa = Annotated[int, Field(ge=-(10**13), le=10**13)]


class Line(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Id | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    product_id: Id | None = None
    cartons: Annotated[int, Field(ge=0, le=1_000_000)] | None = None
    pack_size: Pack | None = None
    loose_pieces: Annotated[int, Field(ge=0, le=10_000_000)] = 0
    rate_paisa: Annotated[int, Field(ge=0, le=10**12)] | None = None
    rate_per: Literal["piece", "carton"] = "piece"
    discount_paisa: Paisa = 0
    amount_paisa: Paisa | None = None


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supplier_id: Id | None = None
    number: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None = None
    invoice_date: dt.date | None = None
    due_date: dt.date | None = None
    discount_paisa: Paisa = 0
    tax_paisa: Paisa = 0
    other_paisa: Paisa = 0
    total_paisa: Paisa | None = None
    lines: Annotated[list[Line], Field(max_length=400)] = []


@router.put("/api/bill/{key}")
def bill_edit(c: C, key: str, given: Edit) -> Answer:
    """What a person corrected or typed. It stays a claim until somebody confirms the bill."""
    c.need("invoice.check")
    key = key_of(key)
    with c.db.tx() as tx:
        i = found(tx.one("select id, state::text as state from wi.invoice where id = %s for update", (key,)))
        if i["state"] != "check":
            raise Problem("WI004", "This invoice is confirmed. Cancel it to enter it again.")
        tx.update("invoice", key, {**given.model_dump(exclude={"lines", "number"}), "number": given.number or None, "subtotal_paisa": sum(x.amount_paisa or 0 for x in given.lines) if given.lines else None})
        old = {str(x["id"]): x for x in tx.all("select * from wi.invoice_line where invoice_id = %s", (key,))}
        keep = {str(x.id) for x in given.lines if x.id}
        tx.run("delete from wi.invoice_line where invoice_id = %s and not id = any(%s::uuid[])", (key, list(keep & old.keys())))
        tx.run("update wi.invoice_line set pos = -pos where invoice_id = %s", (key,))  # makes room for a new order
        for pos, x in enumerate(given.lines, 1):
            values = {**x.model_dump(exclude={"id"}), "pos": pos}
            before = old.get(str(x.id)) if x.id else None
            if before is None:
                tx.insert("invoice_line", {**values, "invoice_id": key, "product_from": "person" if x.product_id else None, "confidence": 1.0, "adds_up": intake.line_adds_up(values)}, "id")
                continue
            if before["product_id"] != x.product_id:
                values |= {"product_from": "person" if x.product_id else None, "product_score": None}
            if any(before[k] != values[k] for k in ("cartons", "pack_size", "loose_pieces", "rate_paisa", "rate_per", "discount_paisa", "amount_paisa")):
                values |= {"confidence": 1.0, "adds_up": intake.line_adds_up(values)}
            tx.update("invoice_line", before["id"], values)
        intake.recheck(tx, key)
    return Answer(_bill(c, key))


@router.post("/api/bill/{key}/product/{line}")
def bill_product(c: C, key: str, line: str, product: Id) -> Answer:
    """One tap on a suggestion: this line is that product."""
    c.need("invoice.check")
    with c.db.tx() as tx:
        row = found(tx.one("select id, pack_size, cartons from wi.invoice_line where id = %s and invoice_id = %s for update", (key_of(line), key_of(key))))
        p = found(tx.one("select id, pieces_per_carton from wi.product where id = %s", (product,)))
        tx.update("invoice_line", row["id"], {"product_id": p["id"], "product_from": "person", "product_score": None, **({"pack_size": p["pieces_per_carton"]} if row["pack_size"] is None and row["cartons"] is not None else {})})
        intake.recheck(tx, key_of(key))
    return Answer(_bill(c, key_of(key)))


# --- the paper itself ------------------------------------------------------------------------------------------


@router.post("/api/bills")
def bill_upload(c: C, file: UploadFile, source: Annotated[str, Form()] = "upload", supplier: Annotated[str | None, Form()] = None) -> Answer:
    """A photo or PDF from the phone. It is read in the background; the bill appears when it is ready."""
    c.need("invoice.check")
    if file.size and file.size > intake.LARGEST:
        raise Problem("WI005", "This file is larger than 25 MB.")
    data = file.file.read(intake.LARGEST + 1)
    try:
        row, new = intake.receive(c.db, c.s, data, source if source in ("upload", "share", "camera") else "upload", file_name=file.filename, person=c.id, supplier=key_of(supplier) if supplier else None)
    except NotReadable as e:
        raise Problem("WI005", str(e)) from None
    if new:
        c.db.call("change_note", c.token, "invoice.check", "document_added", "document", row["id"], {}, {})
    known = c.db.one("select id, code from wi.invoice where document_id = %s", (row["id"],))
    return Answer({"document": row["id"], "new": new, "state": row["state"], "bill": known and known["id"]})


@router.post("/api/document/{key}/again")
def read_again(c: C, key: str) -> Answer:
    c.need("invoice.check")
    d = found(c.db.one("select id, state::text as state from wi.document where id = %s", (key_of(key),)))
    if d["state"] != "failed":
        raise Problem("WI004", "This document was read already.")
    c.db.call("job_add", "read_document", {"document": str(d["id"])}, f"read_document {d['id']}")
    return Answer(None)


@router.get("/api/document/{key}")
def document(c: C, key: str) -> Answer:
    c.need("invoice.check", "finance.view")
    d = found(c.db.one("""select d.id, d.state::text as state, d.mime, d.pages, d.source::text as source, d.sender_name, d.caption, d.file_name, d.error, d.received_at, i.id as bill from wi.document d left join wi.invoice i on i.document_id = d.id where d.id = %s""", (key_of(key),)))
    return Answer(d)


@router.get("/api/document/{key}/page/{n}")
def page(c: C, key: str, n: int) -> Response:
    """One page as an upright picture. The marks of the lines fit exactly on it."""
    c.need("invoice.check", "finance.view")
    d = found(c.db.one("select id, path, mime, raw from wi.document where id = %s and %s between 0 and coalesce(pages, 1) - 1", (key_of(key), n)))
    ready = c.s.quick("pages") / f"{d['id']}-{n}.jpg"
    if not ready.exists():
        import cv2

        turns = (d["raw"] or {}).get("turns") or []
        try:
            picture = preview((c.s.data / d["path"]).read_bytes(), d["mime"], n, turns[n] if n < len(turns) else 0)
        except (NotReadable, FileNotFoundError):
            raise Problem("WI003", "This was not found.") from None
        ok, data = cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 85])
        assert ok
        for old in sorted(ready.parent.glob("*.jpg"), key=lambda f: f.stat().st_mtime)[:-200]:
            old.unlink(missing_ok=True)
        part = ready.with_suffix(".part")
        part.write_bytes(data.tobytes())
        part.replace(ready)
    return FileResponse(ready, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


@router.get("/api/document/{key}/file")
def original(c: C, key: str) -> Response:
    c.need("invoice.check", "finance.view")
    d = found(c.db.one("select id, path, mime, file_name from wi.document where id = %s", (key_of(key),)))
    path = c.s.data / d["path"]
    if not path.exists():
        raise Problem("WI003", "This was not found.")
    # Always as a download: a file from outside is never opened as part of this website.
    return FileResponse(path, media_type=d["mime"], filename=d["file_name"] or path.name, content_disposition_type="attachment")


# --- suppliers -------------------------------------------------------------------------------------------------


@router.get("/api/suppliers")
def suppliers(c: C) -> Answer:
    c.need("invoice.check", "finance.view", "catalogue.manage", "receiving.count")
    money = c.may("finance.view")
    return Answer(c.db.all(f"""select s.id, s.name, s.phone, s.active, (select max(i.created_at) from wi.invoice i where i.supplier_id = s.id) as last_bill{', a.bills, a.billed_paisa, a.paid_paisa, a.claim_paisa, a.owed_paisa' if money else ''}
                                 from wi.supplier s {'join wi.supplier_account a on a.supplier_id = s.id' if money else ''} order by s.active desc, lower(s.name)"""))


@router.get("/api/supplier/{key}")
def supplier(c: C, key: str) -> Answer:
    c.need("finance.view", "invoice.check")
    db, key = c.db, key_of(key)
    s = found(db.one("select id, name, phone, tax_no, address, active from wi.supplier where id = %s", (key,)))
    s["bills"] = reports.bills(db, "i.supplier_id = %s", (key,), 100)
    s["deliveries"] = db.all("""select r.id, r.code, r.state::text as state, r.opened_at, r.verified_at, coalesce(i.number, i.code) as invoice, r.invoice_id, (select coalesce(sum(cartons), 0) from wi.receiving_line l where l.receiving_id = r.id)::int as cartons
                                  from wi.receiving r left join wi.invoice i on i.id = r.invoice_id where r.supplier_id = %s order by r.opened_at desc limit 60""", (key,))
    s["products"] = db.all("""select p.id, p.name || coalesce(' ' || p.brand, '') as product, sum(l.pieces)::int as pieces, count(distinct i.id)::int as bills, max(i.invoice_date) as last,
                                     (array_agg(round(wi.line_piece_cost(l)) order by i.invoice_date desc nulls last))[1] as piece_cost_paisa, (array_agg(round(wi.line_piece_cost(l)) order by i.invoice_date desc nulls last))[2] as before_paisa
                                from wi.invoice_line l join wi.invoice i on i.id = l.invoice_id join wi.product p on p.id = l.product_id where i.supplier_id = %s and i.state = 'confirmed' group by p.id order by last desc nulls last, product limit 200""", (key,))
    if c.may("finance.view"):
        s["account"] = db.one("select bills, billed_paisa, paid_paisa, claim_paisa, owed_paisa from wi.supplier_account where supplier_id = %s", (key,))
        s["payments"] = db.all("""select y.id, y.amount_paisa, y.paid_on, y.method, y.reference, y.reverses, y.invoice_id, coalesce(i.number, i.code) as invoice, p.name as by, exists (select 1 from wi.payment z where z.reverses = y.id) as undone
                                    from wi.payment y join wi.person p on p.id = y.created_by left join wi.invoice i on i.id = y.invoice_id where y.supplier_id = %s order by y.paid_on desc, y.created_at desc limit 200""", (key,))
    return Answer(s)
