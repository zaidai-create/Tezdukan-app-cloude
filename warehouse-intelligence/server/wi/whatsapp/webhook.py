"""What Meta sends to this server. Runs in the web process, does the minimum and answers at once.

A tap on YES or NO is written down here, because only the web server may pass on a person's answer.
Everything else (pictures, bills, questions in words) goes to the worker."""

from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import logging
import re
from typing import Any

from ..config import Settings
from ..db import Database, Row, RuleError

log = logging.getLogger("wi.whatsapp")

UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def hello(s: Settings, mode: str | None, token: str | None, challenge: str | None) -> str | None:
    """Meta asks once whether this address really belongs to us."""
    wanted = s.wa_verify_token.get_secret_value()
    return challenge if mode == "subscribe" and wanted and token and hmac.compare_digest(token.encode(), wanted.encode()) else None


def genuine(s: Settings, body: bytes, signature: str | None) -> bool:
    """Only Meta knows the app secret. Without the right signature nothing is read."""
    secret = s.wa_app_secret.get_secret_value()
    if not secret or not signature or not signature.startswith("sha256="):
        return False
    return hmac.compare_digest(hmac.new(secret.encode(), body, hashlib.sha256).hexdigest(), signature[7:])


def take(db: Database, s: Settings, payload: Any) -> int:
    """Stores every message once (Meta repeats them when an answer is late). Returns how many were new."""
    new = 0
    for value in _values(payload):
        if str((value.get("metadata") or {}).get("phone_number_id")) != s.wa_phone_id:
            continue
        names = {c.get("wa_id") or c.get("user_id"): (c.get("profile") or {}).get("name") for c in value.get("contacts") or [] if isinstance(c, dict)}
        for m in value.get("messages") or []:
            if isinstance(m, dict) and m.get("id"):
                new += _message(db, m, names)
        for state in value.get("statuses") or []:
            if isinstance(state, dict):
                _status(db, state)
    return new


def _values(payload: Any) -> list[Row]:
    if not isinstance(payload, dict):
        return []
    return [c["value"] for e in payload.get("entry") or [] if isinstance(e, dict) for c in e.get("changes") or [] if isinstance(c, dict) and c.get("field") == "messages" and isinstance(c.get("value"), dict)]


def _message(db: Database, m: Row, names: dict[Any, Any]) -> int:
    # People with a WhatsApp user name may send no phone number, only an id that belongs to this business.
    sender = m.get("from")
    phone = f"+{sender}" if sender and str(sender).isdigit() else str(m.get("from_user_id") or "unknown")
    kind = str(m.get("type") or "unknown")
    part = m.get(kind) if isinstance(m.get(kind), dict) else {}
    pressed = (part.get("button_reply") or {}).get("id") if kind == "interactive" else None
    body = part.get("body") or part.get("caption") or (part.get("button_reply") or {}).get("title") or part.get("text")
    detail: Row = {k: part[k] for k in ("id", "mime_type", "filename") if part.get(k)} | {"name": names.get(sender) or names.get(m.get("from_user_id"))}
    if pressed:
        detail["pressed"] = str(pressed)
    with db.tx() as tx:
        person = tx.one("select id, language from wi.person where phone = %s and active", (phone,))
        row = tx.one("""insert into wi.wa_message (wa_id, outgoing, phone, person_id, kind, purpose, body, payload, state) values (%s, false, %s, %s, %s, %s, %s, %s, 'received')
                          on conflict (wa_id) do nothing returning id""", (m["id"], phone, person and person["id"], kind, "document" if kind in ("image", "document") else "chat", str(body)[:4000] if body else None, _json(detail)))
        if row is None:
            return 0
        if pressed is None:
            tx.call("job_add", "wa_in", {"message": str(row["id"])}, f"wa_in {row['id']}")
            return 1
    _pressed(db, str(pressed), phone, person)
    return 1


def _pressed(db: Database, button: str, phone: str, person: Row | None) -> None:
    """q:<question>:<answer>  a button under a question. Buttons can be years old, or made up by somebody."""
    what, _, rest = button.partition(":")
    key, _, answer = rest.partition(":")
    if person is None:
        return
    after: Row = {"person": str(person["id"])}
    if what == "q" and UUID.fullmatch(key) and answer in ("yes", "no", "unsure"):
        try:
            db.call("question_answer_by_phone", phone, key, answer)
            after["saved"] = answer
        except RuleError as e:
            after["problem"] = e.code
            log.info("an answer by WhatsApp was not taken: %s", e.message)
    elif what != "more":
        return
    db.call("job_add", "wa_question", after, f"wa_question {person['id']}")


ORDER = ("queued", "sent", "delivered", "read")


def _status(db: Database, m: Row) -> None:
    state = str(m.get("status"))
    if state == "failed":
        error = next((f"{e.get('code')}: {(e.get('error_data') or {}).get('details') or e.get('title') or ''}" for e in m.get("errors") or [] if isinstance(e, dict)), "failed")
        db.run("update wi.wa_message set state = 'failed', error = %s where wa_id = %s and outgoing", (error[:300], m.get("id")))
    elif state in ORDER:
        # "delivered" can arrive after "read". A message never goes back a step.
        at = dt.datetime.fromtimestamp(int(m["timestamp"]), dt.UTC) if str(m.get("timestamp", "")).isdigit() else dt.datetime.now(dt.UTC)
        db.run("update wi.wa_message set state = %s, delivered_at = case when %s <> 'sent' then coalesce(delivered_at, %s) else delivered_at end where wa_id = %s and outgoing and state = any(%s::wi.wa_state[])",
               (state, state, at, m.get("id"), list(ORDER[: ORDER.index(state)])))


def _json(value: Any) -> Any:
    from psycopg.types.json import Jsonb

    return Jsonb(value)
