"""Finds out what is asked. English, Roman Urdu and Urdu, also mixed and with spelling slips.

First the clear things are taken out of the sentence: the time, codes, bill numbers and names. The
words that are left decide which question it is. The words themselves are in vocabulary.txt."""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from ..core import when
from ..core.search import CODE, Hit, Index, alike, bills_by_number, coded, words
from ..db import Database, Row, Tx

# question: every group of a line has to be found in the sentence, and none that is written with "!".
# The number is how clearly the words point to it. A star marks a name that was found in the sentence
# ("*product", "*carton" …), and "*moment" a time of the day.
RULES: tuple[tuple[str, float, tuple[str, ...]], ...] = (
    ("carton", 9, ("*carton",)), ("evidence", 9.5, ("*carton", "proof")),
    ("delivery", 9, ("*receiving",)), ("evidence", 9.5, ("*receiving", "proof")), ("dispatch", 9, ("*dispatch",)), ("evidence", 9.5, ("*dispatch", "proof")),
    ("bill", 9, ("*invoice",)), ("evidence", 9.5, ("*invoice", "proof")),
    ("evidence", 5, ("proof",)), ("evidence", 7, ("proof", "movement")), ("evidence", 7, ("proof", "carton")), ("evidence", 6.5, ("proof", "arrived")), ("evidence", 6.5, ("proof", "sent")),
    ("bill_differences", 7, ("bill", "differs")), ("bill_differences", 5.5, ("arrived", "differs")), ("bills", 3, ("bill",)), ("bills", 5.8, ("bill", "arrived")), ("bills", 5.5, ("bill", "howmany")), ("bills", 5.6, ("bill", "unverified")), ("bills", 5.6, ("bill", "check")), ("bill_differences", 5.9, ("bill", "low")), ("bill_differences", 6.3, ("supplier", "low")), ("bill_differences", 7.5, ("*supplier", "low")),
    ("unverified", 6, ("movement", "unverified")), ("unverified", 4.4, ("movement",)), ("unverified", 5.2, ("carton", "unverified")), ("unverified", 4.5, ("unverified",)), ("unverified", 5, ("movement", "stock")), ("unverified", 5.5, ("without",)), ("unverified", 6.4, ("sent", "without")), ("unverified", 6.4, ("movement", "without")), ("unverified", 6.4, ("arrived", "without")),
    ("low_stock", 4.5, ("low",)), ("low_stock", 6.2, ("low", "stock")), ("low_stock", 5.6, ("purchases", "should")), ("stock_of", 5, ("*product", "low")),
    ("arrived", 4.2, ("arrived",)), ("arrived", 5.2, ("arrived", "howmany")), ("arrived", 5.2, ("arrived", "carton")), ("arrived", 5.4, ("arrived", "stock")), ("arrived", 5.6, ("*supplier", "arrived")), ("arrived", 6.3, ("*product", "arrived")),
    ("sent", 4.3, ("sent",)), ("sent", 5.3, ("sent", "howmany")), ("sent", 5.3, ("sent", "carton")), ("sent", 5.5, ("sent", "stock")), ("sent", 6, ("*customer",)), ("sent", 6.3, ("*product", "sent")), ("sent", 5.4, ("sold",)),
    ("stock_of", 4.6, ("*product",)), ("stock_of", 6.1, ("*product", "howmany")), ("stock_of", 5.5, ("*product", "stock")), ("stock", 4, ("stock",)), ("stock", 5, ("stock", "howmany")), ("stock", 3.4, ("howmany", "carton")), ("stock", 2.5, ("howmany",)), ("stock", 5.1, ("stock", "all")),
    ("place_of", 6, ("*product", "where")), ("place", 4.8, ("*zone",)), ("place", 6.1, ("*zone", "stock")), ("place", 5.5, ("*zone", "carton")), ("evidence", 5.6, ("*zone", "proof")), ("happened", 6.2, ("*zone", "happened")), ("happened", 6.2, ("*camera", "happened")),
    ("happened", 4.1, ("happened",)), ("happened", 6.3, ("*product", "happened")), ("happened", 6.1, ("*product", "history")), ("evidence", 6.4, ("*product", "proof")),
    ("cases", 4, ("check",)), ("cases", 3.5, ("differs",)), ("cases", 5.2, ("all", "working", "!cameras")), ("cases", 5.3, ("check", "all")), ("cases", 5, ("anyone", "check")),
    ("supplier", 5, ("*supplier",)), ("supplier", 7, ("*supplier", "owed")), ("supplier", 6.4, ("*supplier", "bill")), ("bill_differences", 7.5, ("*supplier", "differs")), ("suppliers", 5, ("owed",)), ("suppliers", 6, ("owed", "supplier")), ("suppliers", 5.2, ("bill", "owed")), ("suppliers", 3, ("supplier",)),
    ("people", 4.4, ("people",)), ("people", 6, ("people", "who")), ("people", 5.5, ("who", "working", "!cameras")), ("people", 6.4, ("*person",)), ("people", 7, ("*person", "people")), ("evidence", 7.2, ("*person", "proof")),
    ("cameras", 4.4, ("cameras",)), ("cameras", 6.4, ("cameras", "working")), ("cameras", 5, ("*camera",)), ("cameras", 5.2, ("*zone", "cameras")), ("evidence", 5.7, ("*camera", "proof")),
    ("money", 5.2, ("value",)), ("money", 6.4, ("value", "stock")), ("money", 5.6, ("price", "stock", "!*product")), ("money", 5, ("purchases",)), ("money", 5.3, ("purchases", "howmany")),
    ("price", 6.5, ("*product", "price")), ("price", 6.6, ("*product", "value")), ("price", 6.2, ("*product", "owed")), ("price", 6.2, ("*product", "purchases")), ("price", 3.6, ("price",)),
    ("questions", 4.9, ("questions",)), ("questions", 5.6, ("questions", "howmany")),
    ("opened", 5, ("opened",)), ("opened", 6, ("opened", "carton")), ("opened", 6.2, ("*product", "opened")),
    ("presence", 6.6, ("anyone", "night")), ("presence", 6.6, ("who", "night")), ("presence", 5.9, ("arrived", "anyone", "!stock", "!carton", "!bill", "!*product", "!*supplier")), ("presence", 4.6, ("anyone",)), ("presence", 6.5, ("people", "*moment")), ("presence", 6.6, ("who", "*moment")), ("presence", 6.6, ("anyone", "*moment")), ("presence", 4.7, ("night",)),
    ("counts", 4.7, ("counting",)), ("learning", 4.9, ("learning",)), ("help", 2, ("help",)), ("help", 5.5, ("help", "questions")), ("thanks", 1.5, ("thanks",)),
)
INTENTS = tuple(dict.fromkeys(r[0] for r in RULES))
CLEAR = 3.0  # below this the words say too little


@dataclass(frozen=True)
class Ask:
    intent: str
    text: str
    span: when.Span | None = None
    things: tuple[Hit, ...] = ()
    clear: float = 0.0
    groups: frozenset[str] = field(default_factory=frozenset)

    def of(self, *types: str) -> list[Hit]:
        return [h for h in self.things if h.type in types]


@lru_cache
def vocabulary() -> dict[str, tuple[frozenset[str], tuple[tuple[str, ...], ...]]]:
    """group: (single words, phrases of several words)"""
    out = {}
    for line in (Path(__file__).parent / "vocabulary.txt").read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            group, _, rest = line.partition(":")
            items = [words(x) for x in rest.split(",")]
            out[group.strip()] = (frozenset(x[0] for x in items if len(x) == 1), tuple(tuple(x) for x in items if len(x) > 1))
    return out


def _forms(word: str) -> list[str]:
    """The word, and the simple form of an Urdu plural: کارٹنوں is کارٹن, کیمروں is کیمرہ, سوالات is سوال."""
    out = [word]
    for end in ("وں", "یں", "ات"):
        if word.endswith(end) and len(word) >= len(end) + 2:
            stem = word[: -len(end)]
            out += [stem, stem + "ہ", stem + "ا", stem + "ی"]
    return out


@lru_cache(maxsize=4096)
def groups_of(word: str) -> frozenset[str]:
    """Which meanings a single word can have. A small slip of the finger is forgiven in longer words."""
    for form in _forms(word):
        if exact := frozenset(g for g, (single, _) in vocabulary().items() if form in single):
            return exact
    if len(word) < 5 or word.isdigit():
        return frozenset()
    near = {g: max((alike(word, w) for w in single if abs(len(w) - len(word)) <= 2 and len(w) >= 5), default=0) for g, (single, _) in vocabulary().items()}
    return frozenset(g for g, a in near.items() if a >= 0.86)


def meanings(tokens: Sequence[str]) -> tuple[set[str], set[int]]:
    """(groups found in the sentence, positions of the words that belong to a phrase)"""
    found: set[str] = set()
    in_phrase: set[int] = set()
    for group, (_, phrases) in vocabulary().items():
        for p in phrases:
            for i in range(len(tokens) - len(p) + 1):
                if tuple(tokens[i : i + len(p)]) == p:
                    found.add(group)
                    in_phrase |= set(range(i, i + len(p)))
    for t in tokens:
        found |= groups_of(t)
    return found, in_phrase


def understand(db: Database | Tx, text: str, site: Row, now: dt.datetime | None = None, index: Index | None = None) -> Ask:
    span, rest = when.find(text, site, now)
    things = coded(db, rest)
    rest = CODE.sub(" ", rest) if things else rest
    tokens = words(rest)
    index = index or Index(db)
    tokens = index.joined(tokens)
    groups, in_phrase = meanings(tokens)
    if not things and any(any(c.isdigit() for c in t) for t in tokens):
        things += bills_by_number(db, rest) if "bill" in groups or (re.fullmatch(r"[\s\w/.#-]{2,20}", rest) and not index.known(tokens)) else []
    if not things:
        # A name may contain an ordinary word ("Low Fat Milk"), so names are looked for in the whole sentence,
        # but only words without another meaning can start one.
        names = index.inside(tokens, lambda i, t: i not in in_phrase and not groups_of(t))
        things += names
    if span and span.kind == "day" and re.search(r"(?i)\b(night|raat|rat)\b|رات", text):
        groups.add("night")
    best, clear = "", 0.0
    there = groups | {f"*{h.type}" for h in things} | ({"*moment"} if span and span.kind == "moment" else set())
    for intent, weight, needs in RULES:
        if weight > clear and all(n[1:] not in there if n.startswith("!") else n in there for n in needs):
            best, clear = intent, weight
    if not best and span:
        best, clear = "happened", CLEAR
    if best in ("help", "thanks") and span:
        best, clear = "happened", CLEAR
    return Ask(best or "unknown", text, span, tuple(things), clear, frozenset(groups))
