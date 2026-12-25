"""One question in, one answer out. The same for the app and for WhatsApp."""

from __future__ import annotations

import datetime as dt
from dataclasses import replace

from ..config import Settings
from ..core.reports import site_of
from ..core.search import Hit
from ..core.when import Span, find
from ..db import Database, Row
from .answers import ANSWERS, Answer, answer
from .understand import CLEAR, Ask, understand


def reply(db: Database, s: Settings, person: Row, text: str, now: dt.datetime | None = None, lang: str | None = None) -> Answer:
    now = now or dt.datetime.now(dt.UTC)
    site = site_of(db)
    ask = understand(db, text[:500], site, now)
    if ask.clear < CLEAR and ask.intent not in ("help", "thanks"):
        ask = _with_help(db, s, ask, site, now) or ask
    return answer(db, ask, site, person, now, lang)


def _with_help(db: Database, s: Settings, ask: Ask, site: Row, now: dt.datetime) -> Ask | None:
    """The optional cloud model may say which of our own questions was meant. It sees the sentence and
    nothing of the warehouse, and it never writes a word of the answer."""
    from ..cloud import Cloud

    cloud = Cloud(db, s)
    chosen = cloud.choose_question(ask.text, tuple(k for k in ANSWERS if k != "unknown")) if cloud.on else None
    if chosen is None:
        return None
    intent, names, time = chosen
    things: list[Hit] = list(ask.things)
    if names and not things:
        things = list(understand(db, names, site, now).things)
    span: Span | None = ask.span or (find(time, site, now)[0] if time else None)
    needs = {"stock_of": "product", "place_of": "product", "price": "product", "place": "zone", "carton": "carton", "supplier": "supplier", "delivery": "receiving", "dispatch": "dispatch", "bill": "invoice"}
    if intent in needs and not any(h.type == needs[intent] for h in things):
        intent = {"supplier": "suppliers", "stock_of": "stock", "bill": "bills", "delivery": "arrived", "dispatch": "sent"}.get(intent, "unknown")
    return replace(ask, intent=intent, things=tuple(things), span=span)
