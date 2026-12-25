"""Which product and which supplier does a bill mean?

An exact match with something a person confirmed before is trusted. Everything else is only a
suggestion that a person sees and confirms once; from then on it is known."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Any

from ..db import Database, Row, Tx
from .parse import IN_NAME, Bill, Line

GOOD, CLEAR = 0.62, 0.07  # how alike a suggestion must be, and how far ahead of the next one

SIZE = re.compile(r"(\d+(?:\.\d+)?)\s*(kgs?|gms?|grams?|g|mls?|ltrs?|lit(?:re|er)s?|l|s|'s|pcs|inch|cm|mm|w|watts?)\b")
UNIT = {"k": ("g", 1000), "g": ("g", 1), "m": ("ml", 1), "l": ("ml", 1000), "s": ("s", 1), "'": ("s", 1), "p": ("s", 1), "i": ("inch", 1), "c": ("cm", 1), "w": ("w", 1)}
FILLER = {"pack", "packet", "pcs", "ctn", "carton", "new", "the", "of", "and", "with", "size", "qty", "x"}


@dataclass(frozen=True)
class Words:
    letters: tuple[str, ...]
    sizes: frozenset[tuple[float, str]]


@lru_cache(4096)
def words(text: str) -> Words:
    t = text.lower()
    for pattern in IN_NAME:
        t = pattern.sub(" ", t)
    t = re.sub(r"(?<=\d)[oO](?=[\d\sgmkl]|$)", "0", t)
    sizes = set()
    for m in SIZE.finditer(t):
        unit, times = ("mm", 1) if m[2] == "mm" else UNIT[m[2][0]]
        sizes.add((round(float(m[1]) * times, 3), unit))
    rest = SIZE.sub(" ", t)
    letters = tuple(w for w in re.findall(r"[a-z\u0600-\u06FF]{2,}|\d+", rest) if w not in FILLER)
    return Words(letters, frozenset(sizes))


def _near(a: str, b: str) -> float:
    if a == b:
        return 1.0
    short, long = sorted((a, b), key=len)
    if len(short) >= 3 and long.startswith(short):
        return 0.8  # `shamp` for `shampoo`
    if len(short) >= 4 and long.endswith(short):
        return 0.7  # `T/Paste` for `toothpaste`
    ratio = SequenceMatcher(None, a, b).ratio()
    return ratio if ratio >= 0.78 and len(short) >= 4 else 0.0


class Catalogue:
    """All products and all names people have confirmed for them."""

    def __init__(self, db: Database | Tx):
        self.products: dict[str, Row] = {str(p["id"]): p for p in db.all(
            """select p.id, p.name, p.brand, p.pieces_per_carton, p.sale_price_paisa, c.piece_cost_paisa::float8 as cost from wi.product p
                 left join wi.product_cost c on c.product_id = p.id where p.active""")}
        self.names: list[tuple[str, Words]] = [(k, words(f"{p['brand'] or ''} {p['name']}")) for k, p in self.products.items()]
        self.names += [(str(a["product_id"]), words(a["text_norm"])) for a in db.all("select product_id, text_norm from wi.product_alias") if str(a["product_id"]) in self.products]
        seen: dict[str, int] = {}
        for _, w in self.names:
            for t in set(w.letters):
                seen[t] = seen.get(t, 0) + 1
        self.rare = {t: math.log(1 + len(self.names) / n) for t, n in seen.items()}
        self.db = db

    def _weight(self, word: str) -> float:
        return self.rare.get(word, math.log(1 + len(self.names)) or 1.0)

    def alike(self, a: Words, b: Words) -> float:
        """0 to 1. `a` is on the bill, `b` in the catalogue."""
        if not a.letters or not b.letters:
            return 0.0
        near = {(x, y): _near(x, y) for x in a.letters for y in b.letters}
        found = sum(self._weight(y) * max(near[x, y] for x in a.letters) for y in b.letters) / sum(self._weight(y) for y in b.letters)
        used = sum(self._weight(x) * max(near[x, y] for y in b.letters) for x in a.letters) / sum(self._weight(x) for x in a.letters)
        score = 0.4 * found + 0.6 * used
        if a.sizes and b.sizes:
            score *= 1.0 if a.sizes & b.sizes else 0.45  # 100 g is not 200 g
        elif a.sizes or b.sizes:
            score *= 0.92
        return score

    def suggest(self, text: str, many: int = 3) -> list[tuple[str, float]]:
        w, best = words(text), dict[str, float]()
        for product, name in self.names:
            best[product] = max(best.get(product, 0.0), self.alike(w, name))
        return sorted(((p, round(s, 3)) for p, s in best.items() if s > 0.3), key=lambda t: -t[1])[:many]

    def find(self, text: str, supplier: Any) -> tuple[str | None, str | None, float | None, int | None]:
        """(product, how it was found, how alike, pack size a person confirmed)"""
        rows = self.db.all("""select product_id, pack_size, supplier_id from wi.product_alias where text_norm = wi.alias_norm(%s) order by (supplier_id is not distinct from %s) desc, times_used desc""", (text, supplier))
        rows = [r for r in rows if str(r["product_id"]) in self.products]
        if rows and supplier and str(rows[0]["supplier_id"]) == str(supplier):
            return str(rows[0]["product_id"]), "learned", 1.0, rows[0]["pack_size"]
        if rows and len({r["product_id"] for r in rows}) == 1:
            return str(rows[0]["product_id"]), "similar", 0.97, rows[0]["pack_size"]  # another supplier calls it that
        top = self.suggest(text, 2)
        if top and top[0][1] >= GOOD and (len(top) == 1 or top[0][1] - top[1][1] >= CLEAR):
            return top[0][0], "similar", top[0][1], None
        return None, None, top[0][1] if top else None, None

    def settle(self, x: Line, product: str | None, pack: int | None) -> bool:
        """Fills what the bill leaves open with what is known about the product. False when it stays
        unclear whether a number means cartons or pieces."""
        p = self.products.get(product or "")
        x.pack = x.pack or pack or (p["pieces_per_carton"] if p else None)
        if x.quantity is not None and x.cartons is None and not x.loose:
            unit = self._unit(x, p)
            if unit == "carton":
                x.cartons, x.quantity, x.rate_per = x.quantity, None, "carton"
            elif unit == "piece":
                x.cartons, x.loose = divmod(x.quantity, x.pack) if x.pack else (None, x.quantity)
                x.quantity, x.rate_per = None, "piece"
            else:
                return False
        elif x.cartons is None and x.loose and x.pack and x.loose >= x.pack:
            x.cartons, x.loose = divmod(x.loose, x.pack)
        if x.rate_per == "unknown":
            x.rate_per = "carton" if x.cartons is not None else "piece"
        return True

    @staticmethod
    def _unit(x: Line, p: Row | None) -> str | None:
        """Is the price that of one piece or of one carton? Earlier prices tell."""
        if x.rate_paisa is None or not x.pack or x.pack < 3:
            return None
        known = p and (p["cost"] or (p["sale_price_paisa"] and p["sale_price_paisa"] * 0.88))
        if not known:
            return None
        off = {unit: abs(math.log(max(x.rate_paisa, 1) / (known * times))) for unit, times in (("piece", 1), ("carton", x.pack))}
        best = min(off, key=lambda u: off[u])
        return best if off[best] < 0.35 and max(off.values()) - off[best] > 0.5 else None


def find_supplier(db: Database | Tx, bill: Bill, sender_phone: str | None, own_name: str | None = None) -> tuple[Any, float, str] | None:
    """(supplier, how sure, how it was found)"""
    suppliers = db.all("select id, name, phone from wi.supplier where active")
    by_phone = {_tail(s["phone"]): s["id"] for s in suppliers if s["phone"]}
    for phone in bill.phones:
        if _tail(phone) in by_phone:
            return by_phone[_tail(phone)], 0.98, "phone"
    if bill.supplier:
        learned = db.all(
            """select distinct i.supplier_id from wi.invoice i join wi.document d on d.id = i.document_id
                where i.state = 'confirmed' and lower(d.raw->'read'->>'supplier') = lower(%s)""", (bill.supplier,))
        if len(learned) == 1:
            return learned[0]["supplier_id"], 0.97, "learned"
    best: tuple[Any, float, str] | None = None
    for s in suppliers:
        for text in [bill.supplier or "", *bill.top]:
            if own_name and _name_alike(text, own_name) > 0.85:
                continue
            score = _name_alike(text, s["name"])
            if score > (best[1] if best else 0.82):
                best = s["id"], score, "name"
    if best:
        return best
    if sender_phone:
        if _tail(sender_phone) in by_phone:
            return by_phone[_tail(sender_phone)], 0.9, "sender"
        # The same salesman has always sent bills of one supplier. Our own people send all kinds.
        rows = db.all(
            """select distinct i.supplier_id from wi.invoice i join wi.document d on d.id = i.document_id where i.state = 'confirmed' and d.sender_phone = %(p)s
                  and not exists (select 1 from wi.person where phone = %(p)s)""", {"p": sender_phone})
        if len(rows) == 1:
            return rows[0]["supplier_id"], 0.75, "sender"
    return None


COMPANY = re.compile(r"\b(co|company|pvt|private|ltd|limited|and|sons|bros|brothers|m/?s|the)\b|[^a-z0-9\u0600-\u06FF ]")


def _name_alike(a: str, b: str) -> float:
    a, b = (re.sub(r"\s+", " ", COMPANY.sub(" ", t.lower())).strip() for t in (a, b))
    if len(a) < 3 or len(b) < 3:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def _tail(phone: str | None) -> str:
    return re.sub(r"\D", "", phone or "")[-10:]


def suggestions(db: Database | Tx, texts: Sequence[str]) -> list[list[Row]]:
    """For the screen: up to three likely products for each text."""
    c = Catalogue(db)
    return [[{"id": p, "name": c.products[p]["name"], "brand": c.products[p]["brand"], "score": s} for p, s in c.suggest(t)] for t in texts]
