"""The worker's side of WhatsApp: sends what is waiting, takes in bills, answers questions.

Two limits are always kept:
  - Free words may only be sent to somebody who wrote in the last 24 hours (Meta's rule). Later ones
    wait here and are sent when that person writes again. The phone notice of the app does not wait.
  - The free monthly allowance is never exceeded, and answers to people always have room in it."""

from __future__ import annotations

import datetime as dt
import logging
from collections.abc import Callable
from typing import Any

from ..config import Settings
from ..core import notify
from ..core.reports import site_of
from ..core.wording import NOTICES, WHATSAPP, fill, word
from ..db import Database, Row, Tx
from ..documents import intake
from ..documents.read import NotReadable
from .client import LARGEST_FILE, Refused, WhatsApp

log = logging.getLogger("wi.whatsapp")

OPEN = dt.timedelta(hours=23, minutes=50)
# Which share of the month's free messages each kind may use up. Answers to people come first.
ROOM = {"chat": 1.0, "document": 1.0, "summary": 0.95, "alert": 0.9, "question": 0.6}
Answer = Callable[[Database, Settings, Row, str], Any]


def may_write(db: Database | Tx, phone: str, now: dt.datetime | None = None) -> bool:
    last = db.value("select max(at) from wi.wa_message where phone = %s and not outgoing", (phone,))
    return last is not None and last > (now or dt.datetime.now(dt.UTC)) - OPEN


def left(db: Database | Tx, s: Settings, purpose: str) -> int:
    used = db.value("select wi.wa_used() + (select count(*) from wi.wa_message where outgoing and state = 'queued')")
    return int(s.wa_monthly_free * ROOM[purpose]) - used


def say(tx: Tx, person: Row, purpose: str, body: str, kind: str = "text", payload: Row | None = None, question: Any = None) -> str:
    """Puts one message in the queue."""
    row = tx.insert("wa_message", {"outgoing": True, "phone": person["phone"], "person_id": person["id"], "kind": kind, "purpose": purpose, "body": body, "payload": payload or {}, "question_id": question, "state": "queued"}, "id")
    tx.call("job_add", "wa_send", {"message": str(row["id"])}, f"wa_send {row['id']}")
    return str(row["id"])


class Talk:
    def __init__(self, db: Database, s: Settings, wa: WhatsApp, answer: Answer | None = None):
        self.db, self.s, self.wa = db, s, wa
        self._answer = answer

    # --- out ------------------------------------------------------------------------------------------

    def send(self, message: Any) -> str | None:
        """Sends one message from the queue. Returns its new state."""
        m = self.db.one("select * from wi.wa_message where id = %s and outgoing and state in ('queued', 'held')", (message,))
        if m is None or not self.wa.on:
            return None
        if left(self.db, self.s, m["purpose"]) < 0:
            return self._mark(m, "failed", "The free messages of this month are used up")
        inside = may_write(self.db, m["phone"])
        if not inside and not (self.s.wa_template and m["purpose"] in ("alert", "summary")):
            return self._mark(m, "held", None)
        try:
            key = self._out(m) if inside else self.wa.template(m["phone"], self.s.wa_template, self.s.wa_template_language, m["body"])
        except Refused as e:
            if e.code == 131047:  # their clock says that the 24 hours are over
                return self._mark(m, "held", None)
            if e.again:
                raise
            log.warning("WhatsApp refused a message: %s", e)
            return self._mark(m, "failed", str(e))
        self.db.run("update wi.wa_message set state = 'sent', wa_id = %s, at = now(), error = null where id = %s", (key, m["id"]))
        if m["question_id"]:
            self.db.run("update wi.question set sent_at = now() where id = %s", (m["question_id"],))
        return "sent"

    def _mark(self, m: Row, state: str, error: str | None) -> str:
        self.db.run("update wi.wa_message set state = %s, error = %s where id = %s", (state, error, m["id"]))
        return state

    def _out(self, m: Row) -> str:
        p: Row = m["payload"]
        media = self._media(p.get("evidence"))
        if p.get("buttons"):
            return self.wa.buttons(m["phone"], m["body"], [(k, t) for k, t in p["buttons"]], media)
        if media:
            return self.wa.file(m["phone"], media[0], media[1], m["body"] or "")
        return self.wa.text(m["phone"], m["body"])

    def _media(self, evidence: Any) -> tuple[str, str] | None:
        """Hands a picture or clip to WhatsApp. When that fails the words still go out."""
        e = self.db.one("select path, mime, bytes from wi.evidence where id = %s and state = 'ready'", (evidence,)) if evidence else None
        if e is None or (self.site()["settings"] or {}).get("whatsapp_pictures") == "off":
            return None
        kind = "video" if e["mime"] == "video/mp4" else "image" if e["mime"] in ("image/jpeg", "image/png") else None
        path = self.s.data / e["path"]
        if kind is None or not path.exists() or path.stat().st_size > LARGEST_FILE[kind]:
            return None
        try:
            return kind, self.wa.upload(path.read_bytes(), e["mime"], path.name)
        except Refused as e2:
            if e2.again:
                raise
            log.warning("WhatsApp did not take a picture: %s", e2)
            return None

    def site(self) -> Row:
        return site_of(self.db)

    # --- notices ----------------------------------------------------------------------------------------

    def notice(self, notification: Any) -> str | None:
        n = self.db.one("select n.*, p.phone, p.language from wi.notification n join wi.person p on p.id = n.person_id where n.id = %s and p.active", (notification,))
        if n is None or n["read_at"] or not n["phone"] or not self.wa.on:
            return None
        title, text = notify.text(self.db, n, n["language"])
        if not title:
            return None
        proof = self.db.value("""select e.id from wi.evidence_link l join wi.evidence e on e.id = l.evidence_id and e.state = 'ready' and e.kind in ('snapshot', 'filmstrip', 'photo')
                                  where l.type = 'case' and l.id::text = %s order by (e.kind = 'snapshot') desc, e.from_at limit 1""", (n["data"].get("case"),))
        person = {"id": n["person_id"], "phone": n["phone"]}
        with self.db.tx() as tx:
            return say(tx, person, "summary" if n["kind"] == "summary" else "alert", _body(f"*{title}*", text, self.link(n["link"])), payload={"evidence": str(proof) if proof else None, "notification": str(n["id"])})

    def link(self, path: str | None) -> str:
        """A link into the app, when the app can be reached from outside this computer."""
        home = self.s.public_url.rstrip("/")
        return f"{home}{path}" if path and not any(x in home for x in ("127.0.0.1", "localhost")) else ""

    def release(self, phone: str) -> int:
        """Somebody wrote: what waited for this moment may go out now. Old news is dropped."""
        rows = self.db.all("select id, purpose, payload, at from wi.wa_message where phone = %s and outgoing and state = 'held' order by at desc", (phone,))
        summary = next((r["id"] for r in rows if r["purpose"] == "summary" and r["at"] > dt.datetime.now(dt.UTC) - dt.timedelta(days=2)), None)
        alerts = [r["id"] for r in rows if r["purpose"] == "alert" and self._still_matters(r)][:3]
        send = [x for x in (*reversed(alerts), summary) if x]
        with self.db.tx() as tx:
            for r in rows:
                if r["id"] in send:
                    tx.run("update wi.wa_message set state = 'queued' where id = %s", (r["id"],))
                    tx.call("job_add", "wa_send", {"message": str(r["id"])}, f"wa_send {r['id']}")
                else:
                    tx.run("update wi.wa_message set state = 'failed', error = 'No longer needed' where id = %s", (r["id"],))
        return len(send)

    def _still_matters(self, r: Row) -> bool:
        return bool(self.db.value("""select n.read_at is null and coalesce(k.state = 'open', true) from wi.notification n left join wi."case" k on k.id::text = n.data->>'case' where n.id::text = %s""", (r["payload"].get("notification"),)))

    # --- questions with buttons ---------------------------------------------------------------------------

    def question(self, person: Any, saved: str | None = None, problem: str | None = None, only: Any = None) -> str | None:
        """Sends the next question, with the picture and three buttons. `saved` is the answer just given."""
        p = self.db.one("select p.id, p.phone, p.language from wi.person p where p.id = %s and p.active and wi.may(p.role, 'review.answer')", (person,))
        if p is None or not p["phone"] or not self.wa.on:
            return None
        lang = p["language"]
        before = fill(WHATSAPP["problem" if problem else "saved"], lang, {"answer": word(saved, lang) if saved else ""}) if saved or problem else ""
        q = self.db.one(
            """select q.id, q.kind::text as kind, q.data, coalesce(f.id, s.id, k.id) as evidence from wi.question q join wi.movement m on m.id = q.subject_id
                 join lateral (select * from wi.movement_view v where v.movement_id = m.id order by v.score desc limit 1) v on true
                 left join wi.evidence k on k.id = v.clip_id and k.state = 'ready' and k.mime = 'video/mp4' left join wi.evidence f on f.id = v.strip_id and f.state = 'ready'
                 left join wi.evidence s on s.id = v.snapshot_id and s.state = 'ready'
                where q.kind = 'is_movement' and q.answer is null and q.withdrawn_at is null and q.expires_at > now() and (%s::uuid is null or q.id = %s) and coalesce(k.id, f.id, s.id) is not null
                  and not exists (select 1 from wi.wa_message w where w.question_id = q.id and w.phone = %s and w.state in ('queued', 'sent', 'delivered', 'read') and w.at > now() - interval '10 minutes')
                order by q.priority desc, q.created_at limit 1""", (only, only, p["phone"]))
        with self.db.tx() as tx:
            if q is None or left(tx, self.s, "question") <= 0:
                return say(tx, p, "chat", _body(before, fill(WHATSAPP["no_more"], lang))) if only is None else None
            waiting = tx.value("select count(*) from wi.question where answer is null and withdrawn_at is null and expires_at > now() and kind = 'is_movement'")
            from ..core.search import movements_by_id  # avoids a circle of imports at start

            told = movements_by_id(tx, [tx.value("select subject_id from wi.question where id = %s", (q["id"],))], lang, self.site())
            about = f"{told[0]['when']}, {told[0]['text']}" if told else ""
            text = _body(before, f"*{fill(WHATSAPP['is_movement'], lang)}*", about, fill(WHATSAPP["waiting"], lang, {"n": waiting - 1}) if waiting > 1 else "")
            buttons = [[f"q:{q['id']}:{a}", word(a, lang)] for a in ("yes", "no", "unsure")]
            return say(tx, p, "question", text, "buttons", {"buttons": buttons, "evidence": str(q["evidence"])}, q["id"])

    # --- in -------------------------------------------------------------------------------------------------

    def come_in(self, message: Any) -> None:
        """A message from outside: a bill, or a question in words."""
        m = self.db.one("select * from wi.wa_message where id = %s and not outgoing", (message,))
        if m is None:
            return
        person = self.db.one("select id, name, role::text as role, phone, language from wi.person where id = %s and active", (m["person_id"],)) if m["person_id"] else None
        if person:
            self.release(m["phone"])
            try:
                self.wa.seen(m["wa_id"])
            except Refused:
                pass  # only a courtesy
        if m["kind"] in ("image", "document"):
            self._bill(m, person)
        elif person and m["kind"] == "text" and m["body"]:
            self._reply(m, person)
        elif person and m["kind"] in ("audio", "video", "sticker", "location", "contacts"):
            self._tell(person, WHATSAPP["only_text"])
        # Words from an unknown number get no reply: nothing about the warehouse is told to strangers.

    def _bill(self, m: Row, person: Row | None) -> None:
        p: Row = m["payload"]
        if not p.get("id"):
            return
        try:
            data = self.wa.download(str(p["id"]))
            d, new = intake.receive(self.db, self.s, data, "whatsapp", file_name=p.get("filename"), sender_phone=m["phone"] if m["phone"].startswith("+") else None, sender_name=p.get("name"), caption=m["body"], person=person and person["id"])
        except NotReadable as e:
            log.info("a file by WhatsApp was not taken: %s", e)
            if person:
                self._tell(person, WHATSAPP["wrong_file"])
            return
        self.db.run("update wi.wa_message set document_id = %s where id = %s", (d["id"], m["id"]))
        if person and not new:
            code = self.db.value("select coalesce(number, code) from wi.invoice where document_id = %s", (d["id"],))
            self._tell(person, WHATSAPP["known_file"], code=code or "–")

    def bill_read(self, document: Any, invoice: Row | None) -> None:
        """Tells the person who sent a bill what was read. Suppliers get no message."""
        m = self.db.one("""select m.*, p.language from wi.wa_message m join wi.person p on p.id = m.person_id and p.active where m.document_id = %s and not m.outgoing order by m.at limit 1""", (document,))
        if m is None or not self.wa.on:
            return
        lang, person = m["language"], {"id": m["person_id"], "phone": m["phone"]}
        if invoice is None:
            state = self.db.value("select state::text from wi.document where id = %s", (document,))
            self._tell({**person, "language": lang}, WHATSAPP["not_a_bill" if state == "not_invoice" else "unreadable"])
            return
        from ..assistant.answers import bill_lines

        with self.db.tx() as tx:
            say(tx, person, "document", _body(*bill_lines(tx, invoice["id"], lang), self.link(f"/bills/{invoice['id']}")))

    def _tell(self, person: Row, pair: tuple[str, str], **values: Any) -> None:
        with self.db.tx() as tx:
            say(tx, person, "chat", fill(pair, person["language"], values))

    def _reply(self, m: Row, person: Row) -> None:
        if self._answer is None:
            return
        a = self._answer(self.db, self.s, person, m["body"])
        if a.intent == "questions":
            self.question(person["id"])
            return
        proof = [p["id"] for p in a.proof if p["state"] == "ready"][:3]
        with self.db.tx() as tx:
            say(tx, person, "chat", _body(*a.plain(12), self.link(a.link)), payload={"evidence": str(proof[0])} if len(proof) == 1 else None)
            for key in proof if len(proof) > 1 else []:
                say(tx, person, "chat", "", payload={"evidence": str(key)})


def _body(*parts: str | None) -> str:
    return "\n".join(p for p in parts if p).strip()


__all__ = ["NOTICES", "Talk", "left", "may_write", "say"]
