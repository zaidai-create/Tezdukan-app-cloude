"""Tells the right person at the right moment, and otherwise stays quiet.

    quiet    only in the list on the screen
    push     a notice on the phone (free, no limit)
    urgent   also by WhatsApp, inside the monthly allowance

A notice stores what it is about, not a sentence. The words are made when it is shown, in the
language of the person who reads it."""

from __future__ import annotations

import datetime as dt
import json
import logging
from collections.abc import Sequence
from typing import Any

from ..config import Settings
from ..db import Database, Row, Tx
from . import proof
from .clock import today
from .reports import day, day_text, site_of
from .tell import cases
from .wording import NOTICES, fill

log = logging.getLogger("wi.notify")
Db = Database | Tx

PUSH, URGENT = 3.0, 5.0  # weight of a case from which it rings, and from which it also goes to WhatsApp


def told(kind: str, actor: Any = None) -> tuple[str, str] | None:
    """Which records other people have to know about: (who may act on it, how loud)."""
    return {"dispatch_created": ("dispatch.authorise", "push"), "owner_asked": ("dispatch.authorise", "urgent"), "delivery_counted": ("receiving.verify", "push"), "model_changed": ("model.manage", "quiet")}.get(kind)


def tell_new(tx: Tx, now: dt.datetime | None = None) -> int:
    """Goes through everything recorded since the last time: tells people, and cuts the clips that prove it."""
    row = tx.one("select at from wi.bookmark where name = 'told' for update")
    if row is None:
        # The first start: what is already in the book is old news.
        tx.run("insert into wi.bookmark (name, at) select 'told', coalesce(max(id), 0) from wi.event on conflict do nothing")
        return 0
    rows = tx.all("select id, at, kind, person_id, subject_type, subject_id, data from wi.event where id > %s order by id limit 500", (row["at"],))
    for e in rows:
        proof.clip_for_event(tx, e)
        if e["kind"] == "case_opened":
            _case(tx, e)
        elif rule := told(e["kind"]):
            may, loud = rule
            notify(tx, e["kind"], {"id": str(e["subject_id"]), "code": e["data"].get("code"), "who": str(e["person_id"]) if e["person_id"] else None, "note": e["data"].get("note")},
                   f"/{LINKS.get(e['subject_type'], '')}{e['subject_id']}", may, loud, but=e["person_id"])
    if rows:
        tx.run("update wi.bookmark set at = %s where name = 'told'", (rows[-1]["id"],))
    return len(rows)


LINKS = {"case": "check/", "dispatch": "out/", "receiving": "in/", "invoice": "bills/", "carton": "carton/", "model": "learning?", "question": "review?", "product": "stock/"}


def _case(tx: Tx, e: Row) -> None:
    k = tx.one("""select id, kind, weight, state::text as state, subject_id from wi."case" where id = %s""", (e["subject_id"],))
    if k is None or k["state"] != "open":
        return
    may = "invoice.check" if k["kind"].startswith("invoice_") else "case.resolve"
    loud = "urgent" if k["weight"] >= URGENT else "push" if k["weight"] >= PUSH else "quiet"
    link = f"/bills/{k['subject_id']}" if k["kind"].startswith("invoice_") else f"/check/{k['id']}"
    notify(tx, "case", {"case": str(k["id"]), "kind": k["kind"]}, link, may, loud)


def notify(tx: Tx, kind: str, data: Row, link: str | None, may: str, loud: str = "push", but: Any = None) -> list[str]:
    """One notice for everybody who may act on it, except the person who caused it."""
    out = []
    for p in tx.all("select p.id, p.phone from wi.person p join wi.permission r on r.role = p.role and r.action = %s where p.active and p.id is distinct from %s", (may, but)):
        key = str(tx.insert("notification", {"person_id": p["id"], "kind": kind, "data": {**data, "loud": loud}, "link": link}, "id")["id"])
        out.append(key)
        if loud != "quiet":
            tx.call("job_add", "push", {"notification": key}, f"push {key}")
        if loud == "urgent" and p["phone"]:
            tx.call("job_add", "wa_notice", {"notification": key}, f"wa_notice {key}")
    if out:
        tx.run("select pg_notify('wi_live', %s)", (json.dumps({"kind": "notice"}),))
    return out


def text(db: Db, n: Row, lang: str) -> tuple[str, str]:
    """(title, text) of a notice in this language."""
    d: Row = n["data"]
    if n["kind"] == "case":
        found = cases(db, "k.id = %s", (d["case"],), lang, _zone(db), 1)
        return (found[0]["title"], found[0]["text"]) if found else ("", "")
    if n["kind"] == "summary":
        report = day(db, dt.date.fromisoformat(d["day"]), lang)
        return f"{fill(NOTICES['summary'], lang)}, {dt.date.fromisoformat(d['day']):%d/%m/%Y}", "\n".join(day_text(report, lang))
    key = {"dispatch_created": "approve_dispatch", "delivery_counted": "verify_delivery"}.get(n["kind"], n["kind"])
    if n["kind"] == "model_changed":
        from .wording import EVENTS, word

        m = db.one("select task::text as task, version from wi.model where id = %s", (d["id"],)) or {"task": "carry", "version": "?"}
        return fill(EVENTS["model_changed"], lang, {"task": word(m["task"], lang), "version": m["version"]}), ""
    who = db.value("select name from wi.person where id = %s", (d.get("who"),)) if d.get("who") else None
    return fill(NOTICES[key], lang, {**{k: v for k, v in d.items() if isinstance(v, str | int)}, "who": who}), d.get("note") or ""


def _zone(db: Db) -> str:
    return db.value("select timezone from wi.site") or "Asia/Karachi"


def inbox(db: Db, person: Any, lang: str, limit: int = 40) -> list[Row]:
    rows = db.all("select id, kind, data, link, created_at as at, read_at from wi.notification where person_id = %s order by created_at desc limit %s", (person, limit))
    for r in rows:
        r["title"], r["text"] = text(db, r, lang)
        r.pop("data")
    return [r for r in rows if r["title"]]


# --- the phone rings ------------------------------------------------------------------------------------


def push(db: Database, s: Settings, notification: Any, send: Any = None) -> int:
    """Web push to every phone and computer on which this person has allowed notices. Costs nothing."""
    n = db.one("select n.*, p.language from wi.notification n join wi.person p on p.id = n.person_id where n.id = %s", (notification,))
    if n is None or n["read_at"] or not s.push_private_key.get_secret_value():
        return 0
    title, body = text(db, n, n["language"])
    if not title:
        return 0
    return ring(db, s, db.all("select * from wi.push_subscription where person_id = %s", (n["person_id"],)), {"title": title, "body": body[:400], "link": n["link"] or "/", "tag": f"{n['kind']} {n['data'].get('case') or n['data'].get('id') or ''}".strip(), "id": str(n["id"])}, send)


def ring(db: Database, s: Settings, to: Sequence[Row], message: Row, send: Any = None) -> int:
    from pywebpush import WebPushException, webpush

    sent = 0
    for r in to:
        try:
            (send or webpush)(subscription_info={"endpoint": r["endpoint"], "keys": r["keys"]}, data=json.dumps(message, ensure_ascii=False), vapid_private_key=s.push_private_key.get_secret_value(),
                              vapid_claims={"sub": s.push_contact}, ttl=12 * 3600, timeout=10)
            sent += 1
        except WebPushException as e:
            if e.response is not None and e.response.status_code in (404, 410):
                db.run("delete from wi.push_subscription where endpoint = %s", (r["endpoint"],))  # the app was removed from that phone
            else:
                db.run("update wi.push_subscription set failed_at = now() where endpoint = %s", (r["endpoint"],))
                log.warning("a push notice was not accepted: %s", e.response.status_code if e.response is not None else e)
    return sent


# --- once a day --------------------------------------------------------------------------------------------


def daily_summary(tx: Tx, now: dt.datetime | None = None) -> list[str]:
    """At the end of the working day, to everybody who may see money: what came, what went, what is open."""
    now = now or dt.datetime.now(dt.UTC)
    site = site_of(tx)
    if (site["settings"] or {}).get("summary") == "off":
        return []
    when = today(site, now)
    return notify(tx, "summary", {"day": when.isoformat()}, f"/reports/{when.isoformat()}", "finance.view", "urgent")


def remind_questions(tx: Tx) -> list[str]:
    """One notice for all waiting questions, never one for each."""
    n = tx.value("select count(*) from wi.question where answer is null and withdrawn_at is null and expires_at > now()")
    return notify(tx, "questions", {"n": n}, "/review", "review.answer", "push") if n else []
