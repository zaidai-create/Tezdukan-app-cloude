"""Stock, cartons, deliveries, dispatches and counts, and the names they are made of."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from ..core import proof, reports, search
from ..core.tell import cases, events
from ..db import Row, Tx
from .base import Answer, C, Call, P, changes, found, key_of, once
from .do import Id, Key, Pack, Phone, Text
from .look import compare_bill, compare_dispatch

router = APIRouter()

NUMBERS = ("pieces", "bulk_cartons", "labelled_cartons", "open_cartons", "open_pieces", "loose_pieces", "damaged_pieces", "used_pieces", "days_left", "low", "value_paisa")
IN_STOCK = "('arriving', 'sealed', 'open')"


def _being_counted(c: Call) -> set[str]:
    """Products whose number is hidden from those who count: a count that already knows the answer is
    worth nothing."""
    return set() if c.may("case.resolve") else {str(r["product_id"]) for r in c.db.all("select distinct product_id from wi.stock_count where state = 'asked'")}


def _hide(c: Call, rows: list[Row]) -> list[Row]:
    """Prices only for people who may see money, and no number of a product that is being counted."""
    blind = _being_counted(c)
    for r in rows:
        if not c.may("finance.view"):
            for k in ("piece_cost_paisa", "value_paisa"):
                r.pop(k, None)
        if str(r["product_id"]) in blind:
            r.update({k: None for k in NUMBERS if k in r}, counting=True)
    return rows


# --- stock --------------------------------------------------------------------------------------------------


@router.get("/api/stock")
def stock(c: C, everything: bool = False) -> Answer:
    c.need("stock.view")
    return Answer(_hide(c, reports.stock(c.db, "true" if everything else "s.active", (), 5000)))


@router.get("/api/stock/{key}")
def stock_of(c: C, key: str) -> Answer:
    """One product: how much, where, how it changed, what it costs, and what happened to it."""
    c.need("stock.view")
    db, key = c.db, key_of(key)
    p = found(db.one("""select p.*, z.name as home_zone from wi.product p left join wi.zone z on z.id = p.home_zone_id where p.id = %s""", (key,)))
    p.pop("search")
    row = _hide(c, reports.stock(db, "s.product_id = %s", (key,), 1))[0]
    out: Row = {"product": p, "stock": row, "counting": bool(row.get("counting"))}
    out["barcodes"] = db.all("select code, pieces from wi.barcode where product_id = %s order by pieces, code", (key,))
    out["cartons"] = db.all(f"select id, code, state::text as state, pack_size, pieces, place_name as place, place_from, place_at from wi.carton_now where product_id = %s and state in {IN_STOCK} order by state desc, place_name, code limit 500", (key,))
    if not out["counting"]:
        out["packs"] = db.all("select pack_size, (pieces / pack_size)::int as cartons, pieces from wi.balance where product_id = %s and account = 'bulk' and pieces > 0 order by pack_size desc", (key,))
        out["history"] = reports.product_history(db, key, 60, c.site)
    out["counts"] = db.all("""select n.id, n.state::text as state, n.account::text as account, n.pack_size, n.reason, n.created_at, n.counted_at, n.decided_at, w.name as counted_by, t.code as carton
                                from wi.stock_count n left join wi.person w on w.id = n.counted_by left join wi.carton t on t.id = n.carton_id where n.product_id = %s order by n.created_at desc limit 12""", (key,))
    if c.may("finance.view") or c.may("invoice.check"):
        out["bought"] = db.all("""select i.id, coalesce(i.number, i.code) as number, i.invoice_date, i.state::text as state, s.name as supplier, i.supplier_id, l.cartons, l.pack_size, l.pieces, round(wi.line_piece_cost(l)) as piece_cost_paisa
                                    from wi.invoice_line l join wi.invoice i on i.id = l.invoice_id left join wi.supplier s on s.id = i.supplier_id where l.product_id = %s and i.state = 'confirmed' order by i.invoice_date desc nulls last limit 24""", (key,))
        out["names"] = db.all("select a.id, a.text_norm as name, s.name as supplier, a.pack_size, a.times_used from wi.product_alias a left join wi.supplier s on s.id = a.supplier_id where a.product_id = %s order by a.times_used desc, a.text_norm limit 60", (key,))
    if c.may("evidence.view"):
        out["events"] = events(db, "e.subject_type = 'product' and e.subject_id = %s or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = 'product' and l.id = %s)", (key, key), c.lang, c.zone, 60)
    return Answer(out)


@router.get("/api/cartons")
def cartons(c: C, page: P, product: str | None = None, place: str | None = None, state: str | None = None, q: str | None = None) -> Answer:
    c.need("stock.view")
    where, params = ["true"], []
    for value, sql in ((product, "n.product_id = %s"), (place, "n.place_id = %s")):
        if value:
            where.append(sql)
            params.append(key_of(value))
    where.append("n.state::text = %s" if state else f"n.state in {IN_STOCK}")
    params += [state] if state else []
    if q:
        where.append("(n.code ilike %s or n.product_name ilike %s)")
        params += [f"%{q.strip()}%"] * 2
    if page.before:
        where.append("n.code < %s")
        params.append(page.before)
    return Answer(c.db.all(f"""select n.id, n.code, n.state::text as state, n.product_id, n.product_name as product, n.brand, n.pack_size, n.pieces, n.place_name as place, n.place_from, n.place_at
                                 from wi.carton_now n where {' and '.join(where)} order by n.code desc limit %s""", [*params, page.limit]))


@router.get("/api/carton/{code}")
def carton(c: C, code: str) -> Answer:
    """One carton's whole life. The videos in it only for people who may see videos."""
    c.need("stock.view")
    story = found(search.carton_story(c.db, code, c.lang) if len(code) <= 40 else None)
    if not c.may("evidence.view"):
        story["story"], story["sightings"] = [], []
    if not (c.may("invoice.check") or c.may("finance.view")):
        story.pop("invoice", None), story.pop("invoice_id", None)
    return Answer(story)


@router.get("/api/code")
def code(c: C, text: Annotated[str, Query(min_length=1, max_length=200)]) -> Answer:
    """What is this? For everything that can be scanned: carton labels, place signs and barcodes."""
    return Answer(what_is(c.db, text))


def what_is(db: Any, text: str) -> Row:
    text = text.strip()
    label = db.one("select l.code, l.used_at, l.void_at from wi.label l where l.code = wi.label_clean(%s)", (text,))
    if label:
        have = db.one("select id, code, state::text as state, product_id, product_name as product, brand, pack_size, pieces, place_id, place_name as place from wi.carton_now where code = %s", (label["code"],))
        return {"type": "carton", **have} if have else {"type": "label", "code": label["code"], "void": bool(label["void_at"])}
    if text.upper().startswith("P-") and text[2:].isdigit():
        place = db.one("select id, name, kind::text as kind from wi.zone where place_tag = %s and active", (int(text[2:]) % 10_000,))
        if place:
            return {"type": "zone", **place}
    bar = db.one("select b.code, b.pieces, p.id, p.name, p.brand, p.pieces_per_carton, p.label_cartons from wi.barcode b join wi.product p on p.id = b.product_id where b.code = %s", (text,))
    return {"type": "product", **bar} if bar else {"type": "unknown", "text": text}


# --- deliveries ---------------------------------------------------------------------------------------------------


@router.get("/api/in")
def deliveries(c: C, page: P, state: str | None = None) -> Answer:
    c.need("receiving.count", "receiving.verify", "finance.view", "stock.view")
    return Answer(_list(c, "receiving", page, state))


@router.get("/api/out")
def dispatches(c: C, page: P, state: str | None = None) -> Answer:
    c.need("dispatch.load", "dispatch.create", "finance.view", "stock.view")
    return Answer(_list(c, "dispatch", page, state))


def _list(c: Call, table: str, page: Any, state: str | None) -> list[Row]:
    """Open ones first, then the finished ones, newest first."""
    start, done = ("opened_at", "('verified', 'cancelled')") if table == "receiving" else ("created_at", "('closed', 'cancelled')")
    where, params = [f"r.state::text = '{state}'" if state in ("open", "counted", "verified", "draft", "authorised", "loading", "closed", "cancelled") else "true"], []
    if page.before:
        where += [f"r.{start} < %s::timestamptz", f"r.state in {done}"]
        params.append(page.before)
    ids = [r["id"] for r in c.db.all(f"select r.id from wi.{table} r where {' and '.join(where)} order by r.state in {done}, r.{start} desc limit %s", [*params, page.limit])]
    other, lines = ("supplier", "receiving_line") if table == "receiving" else ("customer", "dispatch_line")
    extra = "r.counted_at, r.verified_at, r.invoice_id, (select coalesce(i.number, i.code) from wi.invoice i where i.id = r.invoice_id) as invoice" if table == "receiving" else "r.authorised_at, r.valid_until, r.closed_at, r.driver"
    count = f"(select coalesce(sum(cartons), 0) from wi.{lines} l where l.{table}_id = r.id)::int as cartons"
    if table == "dispatch":
        count += ", (select count(distinct carton_id) + coalesce(sum(pieces / nullif(pack_size, 0)) filter (where account = 'bulk'), 0) from wi.dispatch_load g where g.dispatch_id = r.id and undone_at is null)::int as loaded"
    return c.db.all(f"""select r.id, r.code, r.state::text as state, r.{start} as at, r.vehicle, o.name as {other}, r.{other}_id, {extra}, {count}, (select count(*) from wi.{lines} l where l.{table}_id = r.id)::int as lines
                          from wi.{table} r left join wi.{other} o on o.id = r.{other}_id where r.id = any(%s) order by r.state in {done}, r.{start} desc""", (ids,))


PEOPLE = "(select name from wi.person where id = r.{0}) as {0}_name"


@router.get("/api/in/{key}")
def delivery(c: C, key: str) -> Answer:
    c.need("receiving.count", "receiving.verify", "finance.view")
    db, key = c.db, key_of(key)
    r = found(db.one(f"""select r.id, r.code, r.state::text as state, r.supplier_id, s.name as supplier, r.invoice_id, r.vehicle, r.note, r.opened_at, r.counted_at, r.verified_at, {', '.join(PEOPLE.format(k) for k in ('opened_by', 'counted_by', 'verified_by'))}
                           from wi.receiving r left join wi.supplier s on s.id = r.supplier_id where r.id = %s""", (key,)))
    r["lines"] = db.all("""select l.id, l.product_id, p.name || coalesce(' ' || p.brand, '') as product, p.label_cartons, l.pack_size, l.cartons, l.loose_pieces, l.damaged_pieces, w.name as counted_by, l.counted_at,
                                  (select count(*) from wi.carton t where t.receiving_id = l.receiving_id and t.product_id = l.product_id and t.pack_size = l.pack_size and t.state <> 'void')::int as labelled
                             from wi.receiving_line l join wi.product p on p.id = l.product_id join wi.person w on w.id = l.counted_by where l.receiving_id = %s order by l.counted_at""", (key,))
    r["cartons"] = db.all("select t.id, t.code, t.product_id, p.name as product, t.pack_size, t.state::text as state, z.name as place from wi.carton t join wi.product p on p.id = t.product_id left join wi.zone z on z.id = t.zone_id where t.receiving_id = %s and t.state <> 'void' order by t.code limit 3000", (key,))
    knows = c.may("receiving.verify") or c.may("finance.view")
    if r["invoice_id"]:
        r["invoice"] = db.one("select id, coalesce(number, code) as number, state::text as state from wi.invoice where id = %s", (r["invoice_id"],))
        # Whoever counts is told which products to look for, never how many the bill claims.
        r["expected"] = db.all("""select l.product_id, p.name || coalesce(' ' || p.brand, '') as product, coalesce(max(l.pack_size), max(p.pieces_per_carton)) as pack_size, bool_or(p.label_cartons) as label_cartons
                                    from wi.invoice_line l join wi.product p on p.id = l.product_id where l.invoice_id = %s group by 1, 2 order by 2""", (r["invoice_id"],))
        if knows:
            r["compare"] = compare_bill(db, r["invoice_id"], key)
    if knows:
        r["gate"] = db.one("select from_at, to_at, recorded, seen, unsure, blind_minutes, usual, unusual from wi.gate_check where subject_type = 'receiving' and subject_id = %s", (key,))
    _what_was_seen(c, r, "receiving", key)
    return Answer(r)


@router.get("/api/out/{key}")
def dispatch(c: C, key: str) -> Answer:
    c.need("dispatch.load", "dispatch.create", "dispatch.authorise", "finance.view")
    db, key = c.db, key_of(key)
    r = found(db.one(f"""select r.id, r.code, r.state::text as state, r.customer_id, u.name as customer, u.phone as customer_phone, r.vehicle, r.driver, r.note, r.created_at, r.authorised_at, r.valid_until, r.loading_at, r.closed_at,
                                r.valid_until < now() as run_out, {', '.join(PEOPLE.format(k) for k in ('created_by', 'authorised_by', 'closed_by'))} from wi.dispatch r left join wi.customer u on u.id = r.customer_id where r.id = %s""", (key,)))
    r["lines"] = db.all("""select l.product_id, p.name || coalesce(' ' || p.brand, '') as product, p.label_cartons, l.pack_size, l.cartons, l.loose_pieces, l.pieces, s.pieces as in_stock, s.labelled_cartons, s.bulk_cartons,
                                  (select z.name from wi.zone z where z.id = p.home_zone_id) as usual_place,
                                  (select jsonb_agg(jsonb_build_object('code', t.code, 'place', t.place_name) order by t.zone_at nulls last, t.code) from (select * from wi.carton_now n where n.product_id = l.product_id and n.state = 'sealed' order by n.code limit 6) t) as pick
                             from wi.dispatch_line l join wi.product p on p.id = l.product_id join wi.stock s on s.product_id = p.id where l.dispatch_id = %s order by product""", (key,))
    blind = _being_counted(c)
    for x in r["lines"]:
        if str(x["product_id"]) in blind:
            x.update(in_stock=None, labelled_cartons=None, bulk_cartons=None, counting=True)
    r["loads"] = db.all("""select g.id, g.product_id, p.name as product, g.account::text as account, g.pack_size, g.pieces, t.code as carton, w.name as loaded_by, g.loaded_at from wi.dispatch_load g join wi.product p on p.id = g.product_id
                             left join wi.carton t on t.id = g.carton_id join wi.person w on w.id = g.loaded_by where g.dispatch_id = %s and g.undone_at is null order by g.loaded_at desc limit 3000""", (key,))
    r["compare"] = compare_dispatch(db, key)
    r["asked"] = db.one("""select id, note, opened_at from wi."case" where kind = 'dispatch_difference' and subject_id = %s and state = 'open'""", (key,))
    if c.may("finance.view") or c.may("case.resolve"):
        r["gate"] = db.one("select from_at, to_at, recorded, seen, unsure, blind_minutes, usual, unusual from wi.gate_check where subject_type = 'dispatch' and subject_id = %s", (key,))
    _what_was_seen(c, r, "dispatch", key)
    return Answer(r)


def _what_was_seen(c: Call, r: Row, kind: str, key: str) -> None:
    if not c.may("evidence.view"):
        return
    r["events"] = events(c.db, "e.subject_type = %s and e.subject_id = %s or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = %s and l.id = %s)", (kind, key, kind, key), c.lang, c.zone, 200, oldest_first=True)
    proof.attach(r["events"], [p for p in proof.of(c.db, kind, key) if p["kind"] in ("clip", "photo")])
    ids = [m["id"] for m in c.db.all("select id from wi.movement where match_type = %s and match_id = %s and verdict not in ('no', 'auto_no') order by started_at limit 200", (kind, key))]
    r["movements"] = search.movements_by_id(c.db, ids, c.lang, c.site) if ids else []
    r["cases"] = cases(c.db, "k.subject_type = %s and k.subject_id = %s", (kind, key), c.lang, c.zone, 20) if c.may("case.resolve") else []


# --- counting -----------------------------------------------------------------------------------------------------


@router.get("/api/counts")
def counts(c: C) -> Answer:
    """What should be counted today. It never says what the book expects."""
    c.need("stock.count")
    rows = c.db.all("""select n.id, n.state::text as state, n.account::text as account, n.pack_size, n.reason, n.created_at, n.product_id, p.name || coalesce(' ' || p.brand, '') as product, t.code as carton,
                              coalesce(t.place_name, z.name) as place, n.counted, n.expected, n.counted_at, w.name as counted_by
                         from wi.stock_count n join wi.product p on p.id = n.product_id left join wi.carton_now t on t.id = n.carton_id left join wi.zone z on z.id = p.home_zone_id left join wi.person w on w.id = n.counted_by
                        where n.state in ('asked', 'counted') order by n.state, n.created_at""")
    if not c.may("case.resolve"):
        rows = [{k: v for k, v in r.items() if k not in ("expected", "counted")} for r in rows if r["state"] == "asked"]
    return Answer(rows)


# --- the catalogue --------------------------------------------------------------------------------------------------


def _short_text(longest: int) -> Any:
    return Annotated[str | None, StringConstraints(strip_whitespace=True, max_length=longest), AfterValidator(lambda v: v or None)]


class Product(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    brand: _short_text(80) = None
    category: _short_text(80) = None
    pieces_per_carton: Pack | None = None
    label_cartons: bool = True
    low_stock_pieces: Annotated[int, Field(ge=0, le=10**8)] | None = None
    sale_price_paisa: Annotated[int, Field(ge=0, le=10**12)] | None = None
    home_zone_id: Id | None = None
    active: bool = True


class Partner(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    phone: Phone = None
    address: _short_text(300) = None
    active: bool = True


class Supplier(Partner):
    tax_no: _short_text(40) = None


Point = Annotated[tuple[float, float], AfterValidator(lambda p: tuple(round(v, 3) for v in p) if all(-1000 <= v <= 1000 for v in p) else _bad())]


def _bad() -> Any:
    raise ValueError("out of range")


class Place(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    kind: Literal["gate", "receiving", "storage", "opening", "dispatch", "office", "other"] = "storage"
    floor: Annotated[list[Point], Field(min_length=3, max_length=40)] | None = None
    place_tag: Annotated[int, Field(ge=200, le=586)] | None = None
    active: bool = True


def save(tx: Tx, c: Call, action: str, table: str, key: Any, values: Row, what: str | None = None) -> Row:
    """Writes one row of the catalogue and notes in the book who changed what."""
    c.need(action)
    what = what or table
    if key is None:
        row = tx.insert(table, {**values, **({"created_by": c.id} if table in ("product", "supplier", "customer") else {})})
        tx.call("change_note", c.token, action, "thing_added", what, row["id"], {"what": what, "name": row["name"]}, {})
        return row
    before = found(tx.one(f"select * from wi.{table} where id = %s for update", (key,)))
    diff = changes(before, values)
    if diff:
        tx.update(table, key, {k: values[k] for k in diff})
        tx.call("change_note", c.token, action, "thing_changed", what, key, {"what": what, "name": values.get("name", before.get("name")), "fields": diff}, {})
    return found(tx.one(f"select * from wi.{table} where id = %s", (key,)))


@router.get("/api/products")
def products(c: C, q: str | None = None, everything: bool = False) -> Answer:
    """For choosing a product: short rows, with barcodes, so a phone can keep them all."""
    where, params = ["true" if everything else "p.active"], []
    if q:
        where.append("p.search like lower(%s)")
        params.append(f"%{q.strip()}%")
    rows = c.db.all(f"""select p.id, p.name, p.brand, p.category, p.pieces_per_carton, p.label_cartons, p.home_zone_id, p.active, coalesce((select jsonb_agg(jsonb_build_array(b.code, b.pieces)) from wi.barcode b where b.product_id = p.id), '[]') as barcodes
                          from wi.product p where {' and '.join(where)} order by lower(p.name), p.brand limit 5000""", params)
    return Answer(rows)


def _catalogue(path: str, table: str, model: type[BaseModel], action: str) -> None:
    def add(c: C, given: BaseModel, key: Key = None) -> Answer:
        return Answer(once(c, key, f"add {table}", lambda tx: _clean(save(tx, c, action, table, None, given.model_dump()))))

    def change(c: C, key: str, given: BaseModel) -> Answer:
        with c.db.tx() as tx:
            return Answer(_clean(save(tx, c, action, table, key_of(key), given.model_dump())))

    # The web framework reads the shape of the request from here.
    add.__annotations__["given"] = change.__annotations__["given"] = model
    router.add_api_route(path, add, methods=["POST"], name=f"add {table}")
    router.add_api_route(path + "/{key}", change, methods=["PUT"], name=f"change {table}")


def _clean(row: Row) -> Row:
    return {k: v for k, v in row.items() if k not in ("search", "created_by")}


_catalogue("/api/product", "product", Product, "catalogue.manage")
_catalogue("/api/supplier", "supplier", Supplier, "catalogue.manage")
_catalogue("/api/customer", "customer", Partner, "catalogue.manage")


class Barcode(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[\x21-\x7e]{3,60}$")]
    pieces: Pack = 1


@router.post("/api/product/{key}/barcode")
def barcode_add(c: C, key: str, given: Barcode) -> Answer:
    c.need("catalogue.manage")
    with c.db.tx() as tx:
        p = found(tx.one("select id, name from wi.product where id = %s", (key_of(key),)))
        tx.insert("barcode", {"code": given.code, "product_id": p["id"], "pieces": given.pieces, "created_by": c.id}, "code")
        tx.call("change_note", c.token, "catalogue.manage", "thing_changed", "product", p["id"], {"what": "product", "name": p["name"], "fields": {"barcode": [None, f"{given.code} × {given.pieces}"]}}, {})
    return Answer({"code": given.code, "pieces": given.pieces})


@router.delete("/api/product/{key}/barcode/{code}")
def barcode_remove(c: C, key: str, code: str) -> Answer:
    c.need("catalogue.manage")
    return Answer(_drop(c, "barcode", "code = %s", code, key, "barcode", "code || ' × ' || pieces"))


@router.delete("/api/product/{key}/name/{name}")
def name_remove(c: C, key: str, name: str) -> Answer:
    """A name on a supplier's bills that was tied to the wrong product."""
    c.need("catalogue.manage")
    return Answer(_drop(c, "product_alias", "id = %s", key_of(name), key, "bill_name", "text_norm"))


def _drop(c: Call, table: str, where: str, value: Any, product: str, field: str, shown: str) -> int:
    with c.db.tx() as tx:
        p = found(tx.one("select id, name from wi.product where id = %s", (key_of(product),)))
        gone = found(tx.one(f"delete from wi.{table} where {where} and product_id = %s returning {shown} as text", (value, p["id"])))
        tx.call("change_note", c.token, "catalogue.manage", "thing_changed", "product", p["id"], {"what": "product", "name": p["name"], "fields": {field: [gone["text"], None]}}, {})
    return 1


@router.get("/api/customers")
def customers(c: C) -> Answer:
    c.need("dispatch.create", "catalogue.manage", "finance.view")
    return Answer(c.db.all("""select u.id, u.name, u.phone, u.address, u.active, (select count(*) from wi.dispatch d where d.customer_id = u.id and d.state = 'closed')::int as dispatches,
                                     (select max(closed_at) from wi.dispatch d where d.customer_id = u.id) as last_at from wi.customer u order by u.active desc, lower(u.name)"""))


# --- places ------------------------------------------------------------------------------------------------------------


@router.get("/api/places")
def places(c: C) -> Answer:
    return Answer(c.db.all("select id, name, kind::text as kind, floor, place_tag, active from wi.zone order by active desc, kind, name"))


@router.post("/api/place")
def place_add(c: C, given: Place, key: Key = None) -> Answer:
    return Answer(once(c, key, "add zone", lambda tx: save(tx, c, "settings.manage", "zone", None, _place(tx, given))))


@router.put("/api/place/{key}")
def place_change(c: C, key: str, given: Place) -> Answer:
    with c.db.tx() as tx:
        return Answer(save(tx, c, "settings.manage", "zone", key_of(key), _place(tx, given, key_of(key))))


def _place(tx: Tx, given: Place, key: str | None = None) -> Row:
    """Every place gets a sign number, so that a sign can be printed and scanned."""
    values = given.model_dump(mode="json")
    if values["place_tag"] is None:
        have = tx.value("select place_tag from wi.zone where id = %s", (key,)) if key else None
        values["place_tag"] = have or tx.value("select min(n) from generate_series(200, 586) n where not exists (select 1 from wi.zone z where z.place_tag = n)")
    return values


@router.get("/api/map")
def plan(c: C) -> Answer:
    """The hall as it is on record: places, what stands there, and what each camera can see of the floor."""
    c.need("stock.view")
    db = c.db
    zones = db.all("select id, name, kind::text as kind, floor, place_tag from wi.zone where active order by name")
    here = {str(r["id"]): r for r in db.all(f"""select place_id as id, count(*)::int as cartons, count(*) filter (where state = 'open')::int as open, sum(pieces)::int as pieces from wi.carton_now where state in {IN_STOCK} and place_id is not null group by 1""")}
    usual = {str(r["id"]): r for r in db.all("select home_zone_id as id, sum(bulk_cartons)::int as cartons, sum(loose_pieces)::int as loose from wi.stock where home_zone_id is not null and active group by 1")}
    top: dict[str, list[Row]] = {}
    for r in db.all(f"""select place as id, product, cartons from (select place_id as place, product_name as product, count(*)::int as cartons, row_number() over (partition by place_id order by count(*) desc) as n
                          from wi.carton_now where state in {IN_STOCK} and place_id is not null group by 1, 2) t where n <= 5 order by cartons desc"""):
        top.setdefault(str(r["id"]), []).append({"product": r["product"], "cartons": r["cartons"]})
    seen = {str(r["zone_id"]): r for r in db.all("select distinct on (zone_id) zone_id, cartons, at from (select zone_id, at, max(cartons) as cartons from wi.visible_count where at > now() - interval '2 days' group by 1, 2) v order by zone_id, at desc")}
    blind = not c.may("case.resolve") and db.value("select exists (select 1 from wi.stock_count where state = 'asked')")
    for z in zones:
        k = str(z["id"])
        z["labelled"] = 0 if blind else (here.get(k) or {}).get("cartons", 0)
        z["open"] = 0 if blind else (here.get(k) or {}).get("open", 0)
        z["usual"] = 0 if blind else (usual.get(k) or {}).get("cartons", 0)
        z["products"] = [] if blind else top.get(k, [])
        z["seen"] = {"cartons": seen[k]["cartons"], "at": seen[k]["at"]} if k in seen and c.may("evidence.view") else None
    cameras = []
    if c.may("evidence.view"):
        for r in db.all("""select c.id, c.name, c.is_gate, c.floor_points, h.status::text as status from wi.camera c join wi.camera_state h on h.camera_id = c.id where c.enabled order by c.name"""):
            cameras.append({**{k: r[k] for k in ("id", "name", "is_gate", "status")}, "area": seen_floor(r["floor_points"])})
    return Answer({"zones": zones, "cameras": cameras, "counting": bool(blind)})


def seen_floor(points: Any) -> list[list[float]] | None:
    """The part of the floor a camera sees, as far as its four or more tie points can be trusted."""
    if not points or len(points) < 4:
        return None
    import numpy as np

    from ..vision.geometry import Floor

    try:
        floor = Floor(points)
    except ValueError:
        return None
    ties = np.asarray(points, float)
    middle, reach = ties[:, 2:].mean(0), float(np.linalg.norm(ties[:, 2:] - ties[:, 2:].mean(0), axis=1).max())
    top = float(ties[:, 1].min())
    ring = [(0.0, 1.0), (0.25, 1.0), (0.5, 1.0), (0.75, 1.0), (1.0, 1.0), (1.0, (1 + top) / 2), (1.0, top), (0.75, top), (0.5, top), (0.25, top), (0.0, top), (0.0, (1 + top) / 2)]
    out = []
    for x, y in floor.many(np.asarray(ring)):
        away = np.array([x, y]) - middle
        far = float(np.linalg.norm(away))
        x, y = middle + away * min(1.0, 1.8 * reach / far) if far > 0 else middle
        out.append([round(float(x), 2), round(float(y), 2)])
    return out
