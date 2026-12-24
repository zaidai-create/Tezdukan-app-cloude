"""Turns rows of the database into sentences and lists for people: events, cases, questions."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from typing import Any

from ..db import Database, Row, Tx
from .wording import (
    BILL_REASONS,
    CASES,
    CHOICES,
    DAYS,
    EVENTS,
    FIELDS,
    OUTCOMES,
    QUESTIONS,
    ZONES,
    cartons,
    clock_text,
    fill,
    isolated,
    people,
    pieces,
    rupees,
    span_text,
    word,
)

NAMED = {
    "product": "select id, name || coalesce(' ' || brand, '') as name from wi.product where id = any(%s)", "zone": "select id, name from wi.zone where id = any(%s)",
    "person": "select id, name from wi.person where id = any(%s)", "camera": "select id, name from wi.camera where id = any(%s)", "carton": "select id, code as name from wi.carton where id = any(%s)",
    "supplier": "select id, name from wi.supplier where id = any(%s)", "customer": "select id, name from wi.customer where id = any(%s)", "receiving": "select id, code as name from wi.receiving where id = any(%s)",
    "dispatch": "select id, code as name from wi.dispatch where id = any(%s)", "invoice": "select id, coalesce(number, code) as name from wi.invoice where id = any(%s)",
}


class Names:
    """Names of things by id, fetched in one go per kind."""

    def __init__(self, db: Database | Tx):
        self.db = db
        self.known: dict[str, str] = {}

    def fetch(self, wanted: Iterable[tuple[str, Any]]) -> None:
        by: dict[str, set[str]] = {}
        for kind, key in wanted:
            if key and str(key) not in self.known:
                by.setdefault(kind, set()).add(str(key))
        for kind, keys in by.items():
            if kind in NAMED:
                self.known |= {str(r["id"]): r["name"] for r in self.db.all(NAMED[kind], (list(keys),))}

    def __getitem__(self, key: Any) -> str | None:
        return self.known.get(str(key)) if key else None


EVENT_ROWS = """select e.id, e.at, e.kind, e.actor_kind::text as actor, e.person_id, e.subject_type, e.subject_id, e.data, p.name as person_name,
    coalesce((select jsonb_agg(jsonb_build_array(l.type, l.id)) from wi.event_link l where l.event_id = e.id), '[]') as links
  from wi.event e left join wi.person p on p.id = e.person_id"""


def events(db: Database | Tx, where: str, params: Sequence[Any], lang: str, zone: str, limit: int = 100, oldest_first: bool = False) -> list[Row]:
    rows = db.all(f"{EVENT_ROWS} where {where} order by e.id {'asc' if oldest_first else 'desc'} limit %s", [*params, limit])
    names = Names(db)
    wanted = [(t, i) for r in rows for t, i in r["links"]]
    wanted += [("zone", r["data"].get(k)) for r in rows for k in ("from", "to") if r["kind"] in ("carton_moved", "movement_seen")]
    wanted += [("camera" if r["subject_type"] == "camera" else "", r["subject_id"]) for r in rows]
    wanted += [("zone", z) for r in rows if r["kind"] == "thing_changed" for z in r["data"].get("fields", {}).get("home_zone_id") or []]
    names.fetch(wanted)
    out = []
    for r in rows:
        out.append({"id": r["id"], "at": r["at"], "kind": r["kind"], "actor": r["actor"], "who": r["person_name"], "text": event_text(r, names, lang, zone),
                    "subject": {"type": r["subject_type"], "id": r["subject_id"]} if r["subject_id"] else None, "links": [{"type": t, "id": i, "name": names[i]} for t, i in r["links"]]})
    return out


def way_text(direction: str | None, start: str | None, end: str | None, lang: str) -> str:
    if direction in ("in", "out"):
        return word(f"way_{direction}", lang)
    if start and start == end:
        return word("way_near", lang, to=end)
    return word("way_inside", lang, **{"from": start or word("somewhere", lang), "to": end or word("somewhere", lang)})


def event_text(r: Row, names: Names, lang: str, zone: str) -> str:
    d: Row = r["data"]
    kind = r["kind"]
    if kind not in EVENTS:
        return kind.replace("_", " ")
    links: dict[str, list[str]] = {}
    for t, i in r["links"]:
        links.setdefault(t, []).append(i)
    first = {t: names[i[0]] for t, i in links.items()}
    if r["subject_type"] == "carton":
        first["carton"] = names[r["subject_id"]]
    values: Row = {k: v for k, v in d.items() if isinstance(v, str | int | float) and not isinstance(v, bool)}
    values |= {k: v for k, v in first.items() if v}
    values |= {"who": r["person_name"] or word("system", lang)}
    if "person" in links:
        values["person"] = names[links["person"][0]]
    for key in ("expected", "counted", "pieces", "left"):
        if isinstance(d.get(key), int):
            values[key] = pieces(abs(d[key]), lang)
    if isinstance(d.get("cartons"), int):
        values["cartons"] = cartons(d["cartons"], lang) if d["cartons"] or not d.get("loose") else pieces(d["loose"], lang)
    if kind in ("carton_moved",):
        values |= {"from": names[d.get("from")], "to": names[d.get("to")] or word("somewhere", lang)}
    elif kind == "movement_seen":
        values |= {"way": way_text(d.get("direction"), names[d.get("from")], names[d.get("to")], lang), "camera": first.get("camera") or word("a_camera", lang)}
    elif kind.startswith("camera_"):
        values |= {"camera": names[r["subject_id"]] or word("a_camera", lang), "status": word(d.get("status", "offline"), lang)}
    elif kind in ("invoice_confirmed", "invoice_read"):
        values["total"] = rupees(d.get("total_paisa"))
    elif kind.startswith("payment_"):
        values["amount"] = rupees(d.get("amount_paisa"))
    elif kind.startswith("case_"):
        title = CASES.get(d.get("case_kind", ""))
        values["case"] = fill(title[0], lang, {"camera": first.get("camera") or word("a_camera", lang)}) if title else ""
        values["outcome"] = fill(OUTCOMES[d["outcome"]], lang) if d.get("outcome") in OUTCOMES else d.get("outcome")
    elif kind == "model_changed":
        values["task"] = word("product_model" if d.get("task") == "product" else d.get("task", ""), lang)
    elif kind in ("thing_added", "thing_changed", "settings_changed"):
        values |= {"what": word(d.get("what", ""), lang), "changes": changes_text(d.get("fields") or {}, names, lang)}
    if "answer" in d:
        values["answer"] = word(d["answer"], lang)
    if "role" in d:
        values["role"] = word(d["role"], lang)
    return fill(EVENTS[kind], lang, values)


def changes_text(fields: Row, names: Names, lang: str) -> str:
    """`pieces in a carton: 48 → 24; brand: nothing → Lux`"""

    def show(key: str, v: Any) -> str:
        if v is None or v in ("", []):
            return word("nothing", lang)
        if isinstance(v, bool):
            return word("yes" if v else "no", lang)
        if key.endswith("_paisa"):
            return isolated(rupees(v), lang)
        if key == "home_zone_id":
            return isolated(names[v] or "?", lang)
        if key == "kind" and v in ZONES:
            return fill(ZONES[v], lang)
        if v in ("on", "off"):
            return word(v, lang)
        if key == "work_days":
            return ", ".join(fill(DAYS[n], lang) for n in v if n in DAYS)
        return isolated(v, lang)

    out = []
    for key in FIELDS:  # always in the same order
        pair = fields.get(key)
        if not isinstance(pair, list) or len(pair) != 2:
            continue
        shapes = key != "work_days" and any(isinstance(v, list | dict) and v for v in pair)
        way = f" {'←' if lang == 'ur' else '→'} "
        out.append(f"{fill(FIELDS[key], lang)}: {word('anew', lang) if shapes else way.join(show(key, v) for v in pair)}")
    return "; ".join(out)


# --- cases ---------------------------------------------------------------------------------------------


def cases(db: Database | Tx, where: str, params: Sequence[Any], lang: str, zone: str, limit: int = 100) -> list[Row]:
    rows = db.all(
        f"""select k.*, p.name as closed_by_name, (select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'state', e.state, 'camera', c.name, 'from', e.from_at) order by e.from_at)
                 from wi.evidence_link l join wi.evidence e on e.id = l.evidence_id left join wi.camera c on c.id = e.camera_id where l.type = 'case' and l.id = k.id) as proof
              from wi."case" k left join wi.person p on p.id = k.closed_by where {where} order by (k.state = 'open') desc, k.weight desc, k.opened_at desc limit %s""", [*params, limit])
    return [case_view(r, db, lang, zone) for r in rows]


def case_view(k: Row, db: Database | Tx, lang: str, zone: str) -> Row:
    names = Names(db)
    d: Row = k["data"]
    links = db.all("select distinct l.type, l.id from wi.event_link l join wi.event_link c on c.event_id = l.event_id and c.type = 'case' and c.id = %s where l.type <> 'case'", (k["id"],))
    names.fetch([(k["subject_type"], k["subject_id"]), *((r["type"], r["id"]) for r in links)])
    by = {r["type"]: r["id"] for r in links}
    values: Row = {key: v for key, v in d.items() if isinstance(v, str | int | float)}
    values |= {t: names[i] for t, i in by.items() if names[i]}
    values["camera"] = values.get("camera") or (names[k["subject_id"]] if k["subject_type"] == "camera" else None) or word("a_camera", lang)
    if "first" in d:
        values["time"] = span_text(d["first"], d["last"], zone)
    if "cartons" in d:
        values["cartons"] = cartons(d["cartons"], lang)
    kind = k["kind"]
    if kind in ("delivery_difference", "dispatch_difference"):
        names.fetch([("product", x["product"]) for x in d.get("lines") or []])
        values["lines"] = "; ".join(_line(x, names, lang) for x in d.get("lines") or []) or "–"
        if kind == "delivery_difference":
            values["invoice"] = d.get("number") or names[k["subject_id"]] or word("no_number", lang)
    elif kind == "count_difference":
        values |= {"counted": pieces(d["counted"], lang), "expected": pieces(d["expected"], lang)} if {"counted", "expected"} <= d.keys() else {}
    elif kind == "carton_seen_after_dispatch":
        values |= {"gone": clock_text(d["gone_at"], zone), "seen": clock_text(d["seen_at"], zone)} if "gone_at" in d else {}
    elif kind == "carton_not_seen" and "last" in d:
        values["last"] = clock_text(d["last"], zone)
    elif kind == "after_hours" and "people" in d:
        names.fetch([("zone", z) for z in d.get("zones", [])])
        places = ", ".join(n for z in d.get("zones", []) if (n := names[z]))
        values |= {"people": people(d["people"], lang), "where": word("in_place", lang, places=places) if places else " "}
    elif kind == "camera_problem":
        values |= {"since": clock_text(k["opened_at"], zone), "status": word(d.get("status", "offline"), lang)}
    elif kind == "gate_difference":
        values |= {"usual": word("usually", lang, share=round(100 * d["usual"])) if d.get("usual") else " "}
    elif kind in ("invoice_check", "invoice_duplicate"):
        # What is wrong now, not what was wrong when the case was opened: somebody may have typed in the rest.
        bill = db.one("select i.number, i.checks, i.state::text as state, s.name as supplier from wi.invoice i left join wi.supplier s on s.id = i.supplier_id where i.id = %s", (k["subject_id"],)) or {}
        reasons = [c for c in bill.get("checks") or [] if not c["ok"]] if bill.get("checks") and k["state"] == "open" else d.get("reasons", [])
        values |= {"invoice": bill.get("number") or d.get("number") or names[k["subject_id"]] or word("no_number", lang), "supplier": bill.get("supplier") or values.get("supplier") or word("unknown_supplier", lang), "reasons": bill_reasons(reasons, lang)}
    title, text = CASES[kind]
    return {
        "id": k["id"], "kind": kind, "state": k["state"], "weight": k["weight"], "opened_at": k["opened_at"], "closed_at": k["closed_at"], "closed_by": k.get("closed_by_name"), "note": k["note"],
        "title": fill(title, lang, values), "text": fill(text, lang, values).replace("\u2068 \u2069", "").replace("  ", " "), "subject": {"type": k["subject_type"], "id": k["subject_id"], "name": names[k["subject_id"]]},
        "outcome": fill(OUTCOMES[k["outcome"]], lang) if k["outcome"] in OUTCOMES else k["outcome"], "choices": [{"code": c, "label": fill(OUTCOMES[c], lang)} for c in CHOICES[kind]],
        "links": [{"type": t, "id": i, "name": names[i]} for t, i in by.items()], "proof": k.get("proof") or [], "data": d,
    }


def _line(x: Row, names: Names, lang: str) -> str:
    product, n = names[x["product"]] or "?", x.get("difference", 0)
    parts = []
    if n:
        parts.append(word("short" if n < 0 else "extra", lang, product=product, n=pieces(abs(n), lang)))
    if x.get("damaged"):
        parts.append(word("damaged", lang, product=product, n=pieces(x["damaged"], lang)))
    return "; ".join(parts)


def bill_reasons(reasons: Sequence[Any], lang: str) -> str:
    out = []
    for r in reasons:
        code, detail = (r, {}) if isinstance(r, str) else (r["code"], r.get("detail") or {})
        if code in BILL_REASONS:
            out.append(fill(BILL_REASONS[code], lang, {k: rupees(v) if k in ("found", "written") else v for k, v in detail.items()}))
    return "; ".join(out) or fill(BILL_REASONS["all_good"], lang)


def question_text(q: Row, lang: str, product: str | None = None) -> str:
    return fill(QUESTIONS[q["kind"]], lang, {"product": product})
