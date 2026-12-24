"""The way of a bill: received → read → compared with what is known → shown to a person.

A bill is what a supplier claims. It never changes stock, and it counts only after a person said yes."""

from __future__ import annotations

import datetime as dt
import hashlib
import logging
import re
import uuid
from pathlib import Path
from typing import Any, Protocol

from ..config import Settings
from ..db import Database, Row, Tx
from . import parse, products
from .read import NotReadable, Reader

log = logging.getLogger(__name__)

KINDS = {b"%PDF-": ("application/pdf", "pdf"), b"\xff\xd8\xff": ("image/jpeg", "jpg"), b"\x89PNG": ("image/png", "png")}
LARGEST = 25_000_000


class CloudReader(Protocol):
    def read_bill(self, data: bytes, mime: str) -> parse.Bill | None: ...


def kind_of(data: bytes) -> tuple[str, str] | None:
    """By the first bytes, not by the name: a file can be called anything."""
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    return next((kind for start, kind in KINDS.items() if data.startswith(start)), None)


def receive(db: Database, settings: Settings, data: bytes, source: str, *, file_name: str | None = None, sender_phone: str | None = None, sender_name: str | None = None,
            caption: str | None = None, person: Any = None, supplier: Any = None) -> tuple[Row, bool]:
    """Keeps the file and queues it for reading. Returns (document, whether it is new)."""
    kind = kind_of(data)
    if kind is None:
        raise NotReadable("Please send a PDF or a photo (JPG or PNG).")
    if len(data) > LARGEST:
        raise NotReadable("This file is larger than 25 MB.")
    digest = hashlib.sha256(data).digest()
    known = db.one("select * from wi.document where sha256 = %s", (digest,))
    if known:
        return known, False
    key = uuid.uuid4()
    path = Path("documents") / f"{dt.datetime.now(dt.UTC):%Y/%m}" / f"{key}.{kind[1]}"
    target = settings.folder("documents").parent / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    with db.tx() as tx:
        # Two copies may arrive in the same second; the second one finds the first.
        row = tx.one(
            """insert into wi.document (id, source, sha256, mime, file_name, path, bytes, sender_phone, sender_name, caption, created_by, supplier_id)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) on conflict (sha256) do nothing returning *""",
            (key, source, digest, kind[0], (file_name or "")[:200] or None, str(path), len(data), sender_phone, sender_name, caption, person, supplier))
        if row:
            tx.call("job_add", "read_document", {"document": str(key)}, f"read_document {key}")
    if row is None:
        target.unlink(missing_ok=True)
        known = db.one("select * from wi.document where sha256 = %s", (digest,))
        assert known
        return known, False
    return row, True


def read_document(db: Database, settings: Settings, reader: Reader, document: Any, cloud: CloudReader | None = None) -> Row | None:
    """Reads one document. Returns the new invoice, or None when it is not a bill."""
    d = db.one("select * from wi.document where id = %s", (document,))
    if d is None or d["state"] not in ("new", "failed"):
        return None
    data = (settings.data / d["path"]).read_bytes()
    try:
        sheets = reader.read(data, d["mime"])
    except NotReadable as e:
        with db.tx() as tx:
            tx.update("document", d["id"], {"state": "failed", "error": str(e), "read_at": dt.datetime.now(dt.UTC)})
            tx.call("event_from_machine", "system", "document_failed", "document", d["id"], {"reason": str(e)}, {})
        return None
    bill = parse.parse(sheets)
    text = "\n\n".join(s.text for s in sheets)
    used = "pdf" if bill.reader == "text" else "ocr"
    if cloud and _weak(bill, text):
        try:
            better = cloud.read_bill(data, d["mime"])
        except Exception:  # the local reading still stands
            log.exception("The cloud reader failed")
            better = None
        if better and _worth(better) > _worth(bill):
            bill, used = better, "cloud"
    raw = {"read": parse.summary(bill), "turns": [x.turn for x in sheets]}
    with db.tx() as tx:
        common = {"reader": used, "text": text[:100_000], "raw": raw, "pages": len(sheets), "read_at": dt.datetime.now(dt.UTC), "error": None}
        if not bill.looks_like_a_bill and not _says_bill(text, d["caption"]):
            tx.update("document", d["id"], {**common, "state": "not_invoice"})
            return None
        invoice = _enter(tx, d, bill)
        tx.update("document", d["id"], {**common, "state": "read", "supplier_id": invoice["supplier_id"]})
        return invoice


def _weak(bill: parse.Bill, text: str) -> bool:
    return not bill.lines or bill.adds_up is not True or any(x.adds_up is False or x.confidence < 0.7 for x in bill.lines) or bill.number is None or bill.date is None


def _worth(bill: parse.Bill) -> float:
    good = sum(1 for x in bill.lines if x.adds_up)
    return good / max(len(bill.lines), 1) + 2 * (bill.adds_up is True) + 0.5 * (bill.number is not None) + 0.5 * (bill.date is not None) + 0.5 * bool(bill.lines) - 0.5 * (bill.adds_up is False)


def _says_bill(text: str, caption: str | None) -> bool:
    return bool(re.search(r"(?i)\b(invoice|cash memo|bill no|credit memo|sales tax)\b|\bبل\b", f"{text} {caption or ''}"))


def _enter(tx: Tx, d: Row, bill: parse.Bill) -> Row:
    site = tx.one("select name from wi.site limit 1")
    supplier = d["supplier_id"]
    sure = 1.0 if supplier else 0.0
    if supplier is None:
        found = products.find_supplier(tx, bill, d["sender_phone"], site["name"] if site else None)
        if found:
            supplier, sure = found[0], found[1]
    catalogue = products.Catalogue(tx)
    lines, unclear = [], 0
    for x in bill.lines:
        product, how, score, pack = catalogue.find(x.description, supplier)
        unclear += not catalogue.settle(x, product, pack)
        lines.append({
            "raw_text": x.raw, "description": x.description, "product_id": product, "product_from": how if product else None, "product_score": score, "cartons": x.cartons, "pack_size": x.pack,
            "loose_pieces": x.loose, "rate_paisa": x.rate_paisa, "rate_per": x.rate_per if x.rate_per in ("piece", "carton") else "piece", "discount_paisa": x.discount_paisa, "amount_paisa": x.amount_paisa, "confidence": round(x.confidence, 3), "adds_up": x.adds_up, "spot": x.spot,
        })
    checks = _checks(bill, lines, supplier, unclear)
    twin = _twin(tx, supplier, bill)
    parts = [sure, *(x["confidence"] for x in lines)] + [0.0] * (bill.number is None) + [0.5] * (bill.date is None)
    invoice = tx.insert("invoice", {
        "document_id": d["id"], "supplier_id": supplier, "number": bill.number, "invoice_date": bill.date, "subtotal_paisa": bill.subtotal_paisa or (bill.lines_paisa if bill.lines else None),
        "discount_paisa": bill.discount_paisa, "tax_paisa": bill.tax_paisa, "other_paisa": bill.other_paisa, "total_paisa": bill.total_paisa, "checks": checks, "confidence": min(parts), "duplicate_of": twin,
    }, "id, code, supplier_id, number, total_paisa")
    for pos, x in enumerate(lines, 1):
        tx.insert("invoice_line", {"invoice_id": invoice["id"], "pos": pos, **x}, "id")
    links = {k: v for k, v in {"document": str(d["id"]), "supplier": supplier and str(supplier), "product": sorted({x["product_id"] for x in lines if x["product_id"]})}.items() if v}
    tx.call("event_from_machine", "ai", "invoice_read", "invoice", invoice["id"], {"number": bill.number, "total_paisa": bill.total_paisa, "lines": len(lines)}, links)
    reasons = [{"code": c["code"], "detail": c.get("detail", {})} for c in checks if not c["ok"]]
    if twin:
        other = tx.value("select coalesce(number, code) from wi.invoice where id = %s", (twin,))
        tx.call("case_open", "invoice_duplicate", "invoice", invoice["id"], {"number": bill.number or invoice["code"], "other": other, "twin": str(twin)}, 3.0, links)
    else:
        tx.call("case_open", "invoice_check", "invoice", invoice["id"], {"number": bill.number or invoice["code"], "reasons": reasons}, 2.5 if reasons else 1.5, links)
    return invoice


def _checks(bill: parse.Bill, lines: list[Row], supplier: Any, unclear: int) -> list[Row]:
    def check(code: str, ok: bool, **detail: Any) -> Row:
        return {"code": code, "ok": ok, **({"detail": detail} if detail else {})}

    new = sum(x["product_id"] is None for x in lines)
    missing = sum((x["cartons"] or 0) * (x["pack_size"] or 0) + x["loose_pieces"] == 0 for x in lines) - unclear
    wrong = sum(x.adds_up is False for x in bill.lines)
    out = [check("supplier_unknown", supplier is not None), check("number_missing", bill.number is not None), check("date_missing", bill.date is not None),
           check("product_unknown", new == 0, n=new), check("quantity_missing", missing <= 0, n=max(missing, 0)), check("unit_unknown", unclear == 0, n=unclear), check("line_sum", wrong == 0, n=wrong)]
    if bill.total_paisa is None:
        out.append(check("total_missing", False))
    else:
        written = bill.total_paisa
        found = bill.lines_paisa - bill.discount_paisa + bill.tax_paisa + bill.other_paisa
        out.append(check("total_sum", bill.adds_up is not False, found=found, written=written))
    if bill.reader == "ocr" and bill.clarity < 0.8:
        out.append(check("hard_to_read", False))
    if not lines:
        out.append(check("no_lines", False))
    return out


def line_adds_up(x: Row) -> bool | None:
    """Quantity × rate − discount = amount, for a line a person typed."""
    units = x["cartons"] if x["rate_per"] == "carton" else (x["cartons"] or 0) * (x["pack_size"] or 0) + (x["loose_pieces"] or 0)
    if not units or x["rate_paisa"] is None or x["amount_paisa"] is None:
        return None
    return abs(units * x["rate_paisa"] - (x["discount_paisa"] or 0) - x["amount_paisa"]) <= max(100, 0.0015 * abs(x["amount_paisa"]))


def recheck(tx: Tx, invoice: Any) -> list[Row]:
    """The same comparisons again, after a person changed something. Nothing is repaired here."""
    i = tx.one("select * from wi.invoice where id = %s", (invoice,))
    assert i
    lines = tx.all("select * from wi.invoice_line where invoice_id = %s order by pos", (invoice,))
    bill = parse.Bill(lines=[parse.Line("", x["description"], amount_paisa=x["amount_paisa"], adds_up=x["adds_up"]) for x in lines], number=i["number"], date=i["invoice_date"],
                      discount_paisa=i["discount_paisa"], tax_paisa=i["tax_paisa"], other_paisa=i["other_paisa"], total_paisa=i["total_paisa"])
    if bill.total_paisa is not None and lines and all(x["amount_paisa"] is not None for x in lines):
        found = bill.lines_paisa - bill.discount_paisa + bill.tax_paisa + bill.other_paisa
        bill.adds_up = abs(found - bill.total_paisa) <= max(200, 0.0002 * bill.lines_paisa)
    checks = _checks(bill, lines, i["supplier_id"], 0) + [c for c in i["checks"] if c["code"] == "hard_to_read" and not c["ok"]]
    parts = [1.0 if i["supplier_id"] else 0.0, *(x["confidence"] if x["confidence"] is not None else 1.0 for x in lines)] + [0.0] * (bill.number is None) + [0.5] * (bill.date is None)
    tx.update("invoice", i["id"], {"checks": checks, "confidence": min(parts), "duplicate_of": _twin(tx, i["supplier_id"], bill, i["id"])})
    return checks


def _twin(tx: Tx, supplier: Any, bill: parse.Bill, but: Any = None) -> Any:
    """The same bill again: photographed twice, or sent as photo and PDF."""
    if bill.number:
        same = tx.one(
            """select id from wi.invoice where id is distinct from %s and state <> 'cancelled' and number_norm = nullif(regexp_replace(upper(%s), '[^A-Z0-9]', '', 'g'), '')
                  and (supplier_id = %s or ((supplier_id is null or %s::uuid is null) and total_paisa = %s)) order by state = 'confirmed' desc, created_at limit 1""",
            (but, bill.number, supplier, supplier, bill.total_paisa))
        if same:
            return same["id"]
    if bill.total_paisa and bill.date and supplier:
        same = tx.one("""select id from wi.invoice where id is distinct from %s and state <> 'cancelled' and supplier_id = %s and invoice_date = %s and total_paisa = %s and (number is null or %s::text is null) order by created_at limit 1""",
                      (but, supplier, bill.date, bill.total_paisa, bill.number))
        return same["id"] if same else None
    return None
