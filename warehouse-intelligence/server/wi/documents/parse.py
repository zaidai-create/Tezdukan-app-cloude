"""From words on a page to a bill: supplier, number, date, lines and totals.

Bills come in every shape, so nothing here knows one supplier's layout. The table is found by its
column headings, and arithmetic decides what a column means: quantity × rate must give the amount.
What does not add up is reported, never quietly repaired."""

from __future__ import annotations

import datetime as dt
import itertools
import re
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from statistics import median
from typing import Any

from .read import Sheet, Word

# --- what comes out ----------------------------------------------------------------------------------


@dataclass
class Line:
    raw: str
    description: str
    cartons: int | None = None
    pack: int | None = None
    loose: int = 0
    # The bill gives one number without saying whether it counts cartons or pieces.
    quantity: int | None = None
    rate_paisa: int | None = None
    rate_per: str = "piece"  # piece | carton | unknown (goes with `quantity`)
    discount_paisa: int = 0
    amount_paisa: int | None = None
    adds_up: bool | None = None  # None: nothing to check with
    confidence: float = 0.0
    spot: dict[str, Any] | None = None  # where on the paper: {"page": 0, "at": [four corners]}

    @property
    def pieces(self) -> int | None:
        if self.cartons is not None and self.pack:
            return self.cartons * self.pack + self.loose
        return self.loose or None if self.cartons is None else None


@dataclass
class Bill:
    lines: list[Line] = field(default_factory=list)
    supplier: str | None = None
    phones: list[str] = field(default_factory=list)
    top: list[str] = field(default_factory=list)  # lines above the table, to look for known suppliers
    number: str | None = None
    date: dt.date | None = None
    subtotal_paisa: int | None = None
    discount_paisa: int = 0
    tax_paisa: int = 0
    other_paisa: int = 0
    total_paisa: int | None = None
    adds_up: bool | None = None
    clarity: float = 1.0
    reader: str = "text"

    @property
    def lines_paisa(self) -> int:
        return sum(x.amount_paisa or 0 for x in self.lines)

    @property
    def looks_like_a_bill(self) -> bool:
        return bool(self.lines) and (self.total_paisa is not None or self.number is not None or len(self.lines) > 1)


# --- numbers -----------------------------------------------------------------------------------------

LOOKALIKE = str.maketrans({"O": "0", "o": "0", "D": "0", "Q": "0", "l": "1", "I": "1", "|": "1", "i": "1", "!": "1", "S": "5", "s": "5", "B": "8", "Z": "2", "z": "2", "G": "6", "b": "6", "٫": ".", "،": ","}
                          | {chr(0x660 + i): str(i) for i in range(10)} | {chr(0x6F0 + i): str(i) for i in range(10)})
MONEY_NOISE = re.compile(r"(?i)\b(rs|pkr|re)\b\.?|₨|/[-=]+|[-=]+$|\s|'")


def numbers(text: str) -> list[float]:
    """What a printed number may be, most likely first. OCR mixes up commas and points."""
    # "97,440/-" is sometimes read as "97,4401-": without that digit the groups are whole again.
    if slash := re.search(r"^\D*(\d{1,3}(?:,\d{2,3})*,\d{3})[1lI|]\s?[-=]+$", text.strip()):
        return numbers(slash[1])
    t = MONEY_NOISE.sub("", text.strip()).strip("*:;_~()[]")
    if not re.search(r"\d", t):
        return []
    if not re.fullmatch(r"-?[\d,.]+", t):
        t = t.translate(LOOKALIKE)
        if not re.fullmatch(r"-?[\d,.]+", t):
            return []
    t = t.rstrip(",.")
    parts = re.split(r"[.,]", t)
    if len(parts) == 1:
        return [float(t)]
    if not all(p.lstrip("-") for p in parts[1:]):
        return []
    whole = float("".join(parts))
    last_is_point = t[-len(parts[-1]) - 1] == "."
    cents = float("".join(parts[:-1]) + "." + parts[-1])
    if len(parts[-1]) == 3:  # 98,208 — or 98.208 read with the wrong mark
        return [whole, cents] if not last_is_point or len(parts) > 2 else [cents, whole]
    return [cents, whole] if last_is_point or len(parts[-1]) != 3 else [whole]


def is_number(text: str) -> bool:
    return bool(numbers(text)) and sum(c.isdigit() for c in text) >= len(re.sub(r"[\s,./=-]|(?i:rs)", "", text)) / 2


UNITS = {"carton": ("ctn", "ctns", "carton", "cartons", "case", "cases", "cs", "box", "boxes", "peti", "bundle", "bdl", "bag", "bags"),
         "piece": ("pcs", "pc", "piece", "pieces", "nos", "no", "ea", "each", "unit", "units"), "dozen": ("dz", "doz", "dozen", "dzn")}
UNIT_OF = {w: unit for unit, words in UNITS.items() for w in words}


def quantity(text: str) -> tuple[int, int | None, str | None] | None:
    """`29 Ctn` → (29, None, carton); `10+2` and `5-12` → (10, 2, None)."""
    t = text.strip().lower()
    unit = None
    m = re.search(r"([a-z]+)\.?$", t)
    if m and m[1] in UNIT_OF:
        unit, t = UNIT_OF[m[1]], t[: m.start()].strip()
    both = re.fullmatch(r"([\d,oOlI]+)\s*[+\-/|]\s*([\d,oOlI]+)", t)
    if both:
        a, b = numbers(both[1]), numbers(both[2])
        return (int(a[0]), int(b[0]), unit) if a and b else None
    for n in numbers(t):
        if n >= 0 and abs(n - round(n)) < 0.005:
            return round(n), None, unit
    return None


def pack_size(text: str) -> int | None:
    """`1x48`, `48`, `48 Pcs`, `6x12` (six boxes of twelve)."""
    t = re.sub(r"(?i)\s*(pcs?|pieces?|'?s|ctn|/)\.?\s*$", "", text.strip().lower().replace("×", "x").replace("*", "x"))
    if not re.fullmatch(r"[\dol]+(\s*x\s*[\dol]+)*", t):
        return None
    size = 1
    for part in re.split(r"\s*x\s*", t):
        size *= int(part.replace("o", "0").replace("l", "1"))
    return size if 1 <= size <= 10_000 else None


IN_NAME = (re.compile(r"(?i)\(?\b(\d{1,4})\s*(?:pcs|pieces|pc)\b\.?(?:\s*/\s*ctn)?\)?"), re.compile(r"(?i)(?<![\d.])1\s*[x×]\s*(\d{1,4})\b"), re.compile(r"(?i)\s[x×]\s*(\d{1,4})\s*$"), re.compile(r"(?i)\b(\d{1,4})\s*[x×]\s*1\b(?!\d)"))


def pack_in_name(text: str) -> int | None:
    for pattern in IN_NAME:
        m = pattern.search(text)
        if m and 2 <= int(m[1]) <= 5000:
            return int(m[1])
    return None


# --- rows and cells ----------------------------------------------------------------------------------


@dataclass
class Cell:
    words: list[Word]

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def x0(self) -> float:
        return self.words[0].x0

    @property
    def x1(self) -> float:
        return self.words[-1].x1

    @property
    def score(self) -> float:
        return min(w.score for w in self.words)


@dataclass
class Row:
    words: list[Word]
    y: float
    height: float

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    def cells(self, gap: float = 0.75) -> list[Cell]:
        out: list[Cell] = []
        for w in self.words:
            if out and w.x0 - out[-1].x1 <= gap * self.height:
                out[-1].words.append(w)
            else:
                out.append(Cell([w]))
        return out


def rows_of(words: Iterable[Word]) -> list[Row]:
    rows: list[list[Word]] = []
    for w in sorted(words, key=lambda w: w.y):
        if rows:
            last = rows[-1]
            size = min(median(x.height for x in last), w.height)
            if w.y - sum(x.y for x in last) / len(last) < 0.55 * size:
                last.append(w)
                continue
        rows.append([w])
    return [Row(sorted(r, key=lambda w: w.x0), sum(w.y for w in r) / len(r), median(w.height for w in r)) for r in rows]


# --- the table ---------------------------------------------------------------------------------------

HEADINGS: dict[str, tuple[str, ...]] = {
    "serial": ("sr", "sr no", "s no", "sno", "sl", "sl no", "serial", "serial no", "#", "no", "sr #", "s #"),
    "code": ("code", "item code", "product code", "sku", "batch", "batch no", "hs code", "barcode", "art no", "article", "expiry"),
    "name": ("description", "item description", "particulars", "particular", "item", "items", "item name", "product", "products", "product name", "product description", "name", "details", "detail", "goods",
             "name of product", "description of goods", "name of item", "product detail", "item particulars"),
    "pack": ("packing", "pack", "pack size", "packsize", "pcs ctn", "pcs per ctn", "pieces per carton", "pcs in ctn", "size", "pkg", "packaging", "ctn size", "pcs carton", "pc ctn", "unit ctn", "units ctn", "pack of"),
    "cartons": ("ctn", "ctns", "carton", "cartons", "qty ctn", "qty in ctn", "ctn qty", "no of ctn", "no of ctns", "no of cartons", "cases", "case", "cs", "c s", "box", "boxes", "bundle", "bundles", "peti", "total ctn", "qty carton", "qty cartons", "ctn pcs", "ctns pcs", "carton pcs", "ctn pc", "ctn loose", "ctn + pcs"),
    "pcs": ("pcs", "pieces", "pc", "piece"),
    "loose": ("loose", "loose pcs", "pcs loose", "loose qty", "loose pieces"),
    "pieces": ("total pcs", "pcs total", "total pieces", "qty pcs", "qty in pcs", "total qty", "net pcs", "units", "total units", "qty pieces", "quantity pcs"),
    "qty": ("qty", "quantity", "qnty", "qty sold", "billed qty", "order qty", "sale qty"),
    "bonus": ("bonus", "scheme", "free", "foc", "free pcs", "bonus pcs", "scheme pcs", "free qty", "bonus qty", "sch"),
    "rate": ("rate", "price", "unit price", "unit rate", "tp", "trade price", "tp rate", "net rate", "rate rs", "price rs", "rate pc", "rate per pc", "rate pcs", "rate piece", "price per piece", "price pc", "price unit", "t price"),
    "rate_carton": ("rate ctn", "rate per ctn", "price ctn", "ctn rate", "price per carton", "price per ctn", "rate carton", "rate per carton", "ctn price", "price carton"),
    "rate_dozen": ("rate dz", "rate per dozen", "rate doz", "price dozen", "rate dozen", "price dz", "price per dozen", "dozen rate"),
    "retail": ("mrp", "retail", "retail price", "rp", "max retail price", "consumer price"),
    "percent": ("disc %", "discount %", "dis %", "disc per", "%", "disc percent", "d %"),
    "discount": ("disc", "discount", "dis", "less", "disc rs", "disc amount", "discount amount", "discount rs", "trade offer", "disc amt"),
    "gross": ("gross", "gross amount", "gross value", "value excl tax", "value excl gst", "gross amt", "amount excl tax", "excl value"),
    "tax": ("gst", "sales tax", "tax", "s tax", "tax amount", "gst amount", "sales tax amount", "stax", "gst rs", "tax amt"),
    "tax_percent": ("gst %", "tax %", "sales tax %"),
    "amount": ("amount", "total", "net amount", "value", "net", "total amount", "net value", "value rs", "amount rs", "total rs", "line total", "total value", "net total", "amt", "net amt", "amount pkr", "total price", "value incl tax", "net amount rs"),
}
KIND_OF = {phrase: kind for kind, phrases in HEADINGS.items() for phrase in phrases}
NUMERIC = {"pack", "cartons", "pcs", "loose", "pieces", "qty", "bonus", "rate", "rate_carton", "rate_dozen", "retail", "percent", "discount", "gross", "tax", "tax_percent", "amount"}


def heading(text: str) -> str | None:
    t = re.sub(r"[.'’]", "", text.lower())
    t = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9%#]+", " ", t)).strip()
    if t in KIND_OF:
        return KIND_OF[t]
    if len(t) >= 5:  # one letter read wrongly
        best = max(KIND_OF, key=lambda p: SequenceMatcher(None, t, p).ratio() if abs(len(p) - len(t)) < 2 else 0)
        if len(best) >= 5 and SequenceMatcher(None, t, best).ratio() >= 0.85:
            return KIND_OF[best]
    return None


@dataclass
class Column:
    kind: str
    x0: float
    x1: float
    shift: float = 0.0  # columns lean on a photo; this follows them down the page

    def distance(self, c: Cell) -> tuple[float, float]:
        """(distance, signed difference) by whichever edge or middle fits best."""
        a, b = self.x0 + self.shift, self.x1 + self.shift
        return min(((abs(d), d) for d in (c.x0 - a, c.x1 - b, (c.x0 + c.x1 - a - b) / 2)), key=lambda t: t[0])


def _headings_in(row: Row) -> list[Column]:
    """Splits a row into the longest known headings."""
    out: list[Column] = []
    for cell in row.cells(1.2):
        words, i = cell.words, 0
        while i < len(words):
            for j in range(len(words), i, -1):
                kind = heading(" ".join(w.text for w in words[i:j]))
                if kind:
                    out.append(Column(kind, words[i].x0, words[j - 1].x1))
                    i = j
                    break
            else:
                i += 1
    return out


def find_table(rows: Sequence[Row]) -> tuple[int, list[Column]] | None:
    best: tuple[int, int, list[Column]] | None = None
    for i, row in enumerate(rows):
        columns = _headings_in(row)
        kinds = {c.kind for c in columns}
        if "name" not in kinds and len(kinds) < 4:
            continue
        if len(kinds) < 3 or not kinds & {"qty", "cartons", "pieces", "pcs", "amount", "rate", "rate_carton"} or len(kinds & NUMERIC) < 2:
            continue
        if best is None or len(columns) > best[0]:
            best = (len(columns), i, columns)
    if best is None:
        return None
    _, i, columns = best
    # Headings in two rows: `Unit` over `Price`.
    if i + 1 < len(rows) and rows[i + 1].y - rows[i].y < 1.6 * rows[i].height and not any(is_number(w.text) for w in rows[i + 1].words):
        i += 1
    return i, _settle(columns)


def _settle(columns: list[Column]) -> list[Column]:
    columns = sorted(columns, key=lambda c: c.x0)
    kinds = Counter(c.kind for c in columns)
    amounts = [c for c in columns if c.kind == "amount"]
    for c in amounts[:-1]:
        c.kind = "gross"
    if kinds["pcs"]:
        for c in columns:
            if c.kind == "pcs":
                c.kind = "loose" if kinds["cartons"] and not kinds["loose"] else "pieces"
    if kinds["qty"] and kinds["cartons"] and not kinds["pieces"] and kinds["pack"]:
        for c in columns:
            if c.kind == "qty":
                c.kind = "pieces"
    seen: set[str] = set()
    out = []
    for c in columns:
        if c.kind in seen and c.kind != "name":
            continue
        seen.add(c.kind)
        out.append(c)
    return out


def _split(row: Row, columns: Sequence[Column]) -> list[Cell]:
    """Cells of a table row. Two numbers standing close are two cells."""
    out: list[Cell] = []
    for w in row.words:
        if out:
            gap = (w.x0 - out[-1].x1) / row.height
            before = out[-1].words[-1]
            close = gap <= 0.75
            if close and len(out[-1].words) == 1 and is_number(before.text) and not is_number(w.text) and gap > 0.15:
                nearest = min(columns, key=lambda c: c.distance(out[-1])[0], default=None)
                close = not (nearest and nearest.kind in ("serial", "code"))  # `2 Tomato Ketchup`: 2 is the row number
            if close and gap > 0.3 and is_number(w.text) and w.text not in "+-x":
                fits_new = min((c.distance(Cell([w]))[0] for c in columns if c.kind in NUMERIC), default=1e9) < 0.6 * row.height
                close = not (is_number(before.text) and fits_new) and not (fits_new and not re.search(r"(?i)^[x×]$", before.text))
            if close:
                out[-1].words.append(w)
                continue
        out.append(Cell([w]))
    return out


def _place(cells: Sequence[Cell], columns: Sequence[Column], size: float) -> dict[int, list[Cell]]:
    """Gives each cell its column, keeping the order from left to right (dynamic programming)."""
    n, m = len(cells), len(columns)
    INF = 1e9

    def cost(i: int, k: int) -> float:
        d = columns[k].distance(cells[i])[0] / size
        numeric = is_number(cells[i].text) or (quantity(cells[i].text) is not None) or pack_size(cells[i].text) is not None
        kind = columns[k].kind
        if kind in NUMERIC and not numeric:
            return d + 6
        if kind == "name":
            inside = columns[k].x0 + columns[k].shift - size <= cells[i].x0 and (k + 1 == m or cells[i].x1 <= columns[k + 1].x1 + columns[k + 1].shift)
            return (0.3 if inside else d) + (2.5 if numeric else 0)
        return d + (0.5 if kind == "code" else 0)

    skip = [5.0 if is_number(c.text) else 3.0 for c in cells]
    # best[i][k]: cells before i placed, the last one in column < k (or in k-1 when that is the name)
    best = [[INF] * (m + 1) for _ in range(n + 1)]
    back: dict[tuple[int, int], tuple[int, int, int | None]] = {}
    best[0][0] = 0.0
    for i in range(n + 1):
        for k in range(m + 1):
            here = best[i][k]
            if here >= INF:
                continue
            if k < m and here < best[i][k + 1]:
                best[i][k + 1], back[i, k + 1] = here, (i, k, None)
            if i < n:
                if here + skip[i] < best[i + 1][k]:
                    best[i + 1][k], back[i + 1, k] = here + skip[i], (i, k, None)
                if k < m:
                    total = here + cost(i, k)
                    after = k if columns[k].kind == "name" else k + 1
                    if total < best[i + 1][after]:
                        best[i + 1][after], back[i + 1, after] = total, (i, k, k)
    k = min(range(m + 1), key=lambda k: best[n][k])
    i, out = n, {}
    while (i, k) != (0, 0):
        pi, pk, placed = back[i, k]
        if placed is not None:
            out.setdefault(placed, []).insert(0, cells[pi])
        i, k = pi, pk
    return out


# --- totals and other fields -------------------------------------------------------------------------

SUMS: tuple[tuple[str, str], ...] = (
    ("ignore", r"previous|prev\b|old balance|opening|net balance|balance|received|paid|advance|cash rec|outstanding|receivable|in words|total (qty|pcs|pieces|ctns?|cartons?|items?)|total no"),
    ("subtotal", r"sub ?-?total|gross (total|amount)|total before|total excl|value excl"),
    ("discount", r"discount|\bdisc\b|\bless\b|rebate|trade offer"),
    ("tax", r"\bgst\b|sales tax|\btax\b|\bs\.?tax\b|\bvat\b"),
    ("other", r"freight|cartage|carriage|loading|labou?r|transport|delivery charges|round"),
    ("total", r"grand ?total|total payable|net payable|net total|net amount|invoice (total|amount|value)|bill (total|amount)|amount payable|\bpayable\b|total amount|total bill|\btotal\b|net bill"),
)
STRONG = re.compile(r"(?i)grand|payable|net|invoice|bill")


def _sum_kind(text: str) -> str | None:
    t = re.sub(r"\s+", " ", text.lower())
    return next((kind for kind, pattern in SUMS if re.search(pattern, t)), None)


def _label_and_number(row: Row) -> tuple[str, list[float], float] | None:
    """`Grand Total   845,328.00` → its label and what the number may be."""
    words = row.words
    for i in range(len(words) - 1, 0, -1):
        found = numbers(words[i].text)
        if found and not words[i].text.endswith("%"):
            label = " ".join(w.text for w in words[:i] if not is_number(w.text))
            return (label, found, words[i].score) if re.search("[A-Za-z]{2}", label) else None
    return None


MONTHS = {m: i + 1 for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"))}
DATES = (re.compile(r"\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})\b"), re.compile(r"(?i)\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*([a-z]{3,9})[\s\-/.,]*(\d{4}|\d{2})\b"),
         re.compile(r"(?i)\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})\b"), re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b"))


def dates(text: str) -> list[dt.date]:
    """Dates as written in Pakistan: the day comes first."""
    out = []
    for n, pattern in enumerate(DATES):
        for m in pattern.finditer(text):
            a, b, c = m.groups()
            try:
                if n == 0:
                    d, mo, y = int(a), int(b), int(c)
                elif n == 1:
                    d, mo, y = int(a), MONTHS[b[:3].lower()], int(c)
                elif n == 2:
                    d, mo, y = int(b), MONTHS[a[:3].lower()], int(c)
                else:
                    d, mo, y = int(c), int(b), int(a)
                out.append(dt.date(y + 2000 if y < 100 else y, mo, d))
            except (KeyError, ValueError):
                continue
    return out


PHONE = re.compile(r"(?<!\d)(?:\+?92|0092|0)[\s\-]?3\d{2}[\s\-]?\d{3}[\s\-]?\d{4}(?!\d)")
NUMBER_LABELS = (re.compile(r"(?i)\b(?:sales?\s*tax\s*)?(?:inv(?:oice)?|bill|memo|voucher|sale|receipt|doc(?:ument)?|slip|order|challan)\.?\s*(?:no|num|number|#|id)?\s*[.:#\-]*\s*(?:no\.?|#)?\s*[:.#]?\s*([A-Z]{0,6}[\-/]?\d[A-Z0-9\-/]*)", re.I),
                 re.compile(r"(?i)^\s*(?:ref(?:erence)?\s*)?(?:no|number|#)\s*[.:#\-]*\s*([A-Z]{0,6}[\-/]?\d[A-Z0-9\-/]*)"))
CUSTOMER = re.compile(r"(?i)^\s*(m/?s\b|to\b|customer|party|bill(ed)? to|buyer|sold to|name\s*:|ship to|consignee|shop\s*:|client)")
TITLE = re.compile(r"(?i)^\W*(sales?\s+)?(tax\s+)?(invoice|bill|cash memo|credit memo|estimate|delivery challan|challan|memo|receipt|quotation|original|duplicate|customer copy|sales tax invoice)\W*$")


def phones(text: str) -> list[str]:
    out = []
    for m in PHONE.finditer(text):
        n = "+92" + re.sub(r"\D", "", m[0])[-10:]
        if n not in out:
            out.append(n)
    return out


def bill_number(rows: Sequence[Row]) -> str | None:
    labels = re.compile(r"(?i)^(inv(oice)?|bill|memo|voucher|receipt|doc(ument)?|slip)\.?\s*(no|number|#)?\.?\s*[:#]?$")
    for pattern in NUMBER_LABELS:
        for i, row in enumerate(rows):
            for cell in row.cells(1.6):
                m = pattern.search(cell.text)
                if m and not dates(cell.text[m.start(1):]) and not PHONE.search(cell.text) and len(re.sub(r"\D", "", m[1])) <= 12:
                    return m[1].strip("-/.").upper()
            # The number may stand to the right of its label, or under it.
            cells = row.cells(0.9)
            for j, cell in enumerate(cells):
                if not labels.match(cell.text.strip()) or pattern is not NUMBER_LABELS[0]:
                    continue
                near = [cells[j + 1].text] if j + 1 < len(cells) else []
                if i + 1 < len(rows):
                    near += [c.text for c in rows[i + 1].cells(0.9) if c.x0 < cell.x1 and c.x1 > cell.x0]
                for text in near:
                    if re.fullmatch(r"(?i)[A-Z]{0,6}[\-/]?\d[A-Z0-9\-/]*", text.strip()) and not dates(text):
                        return text.strip().upper()
    return None


# --- putting it together -----------------------------------------------------------------------------


@dataclass
class _Raw:
    """One table row before its numbers are understood."""

    row: Row
    name: str
    pack: int | None = None
    cartons: tuple[int, int | None, str | None] | None = None
    loose: int | None = None
    pieces: int | None = None
    qty: tuple[int, int | None, str | None] | None = None
    bonus: int = 0
    rate: list[float] = field(default_factory=list)
    percent: float = 0.0
    discount: list[float] = field(default_factory=list)
    tax: list[float] = field(default_factory=list)
    gross: list[float] = field(default_factory=list)
    amount: list[float] = field(default_factory=list)
    score: float = 1.0


def _read_table(rows: Sequence[Row], start: int, columns: list[Column]) -> tuple[list[_Raw], int]:
    out: list[_Raw] = []
    size = median(r.height for r in rows)
    pitch = None
    for i in range(start + 1, len(rows)):
        row = rows[i]
        letters = " ".join(w.text for w in row.words if not is_number(w.text))
        if out and pitch and row.y - out[-1].row.y > 4 * pitch:
            return out, i
        if _sum_kind(letters) and len(re.sub(r"[^A-Za-z]", "", letters)) < 40 and len([w for w in row.words if is_number(w.text)]) <= 4 and _label_and_number(row):
            return out, i
        placed = _place(_split(row, columns), columns, size)
        by = {columns[k].kind: cells for k, cells in placed.items()}
        name = " ".join(c.text for c in by.get("name", []))
        raw = _Raw(row, name.strip(" .:-|"))
        used: list[Cell] = []
        for kind, cells in by.items():
            text = " ".join(c.text for c in cells)
            before = len(used)
            used += cells
            match kind:
                case "pack":
                    raw.pack = pack_size(text)
                case "cartons" | "qty":
                    setattr(raw, kind, quantity(text))
                case "loose" | "pieces":
                    q = quantity(text)
                    setattr(raw, kind, q[0] if q else None)
                case "bonus":
                    q = quantity(text)
                    raw.bonus = q[0] if q else 0
                case "rate" | "rate_carton" | "rate_dozen":
                    raw.rate = numbers(re.sub(r"(?i)/?\s*(pc|pcs|ctn|dz)\.?$", "", text))
                case "percent":
                    raw.percent = (numbers(text.replace("%", "")) or [0.0])[0]
                case "discount" | "tax" | "gross" | "amount":
                    setattr(raw, kind, numbers(text))
                case _:
                    del used[before:]
        has_number = raw.cartons or raw.qty or raw.pieces is not None or raw.amount
        if not has_number:
            # The rest of a long name, or a remark.
            if out and name and pitch is not None and row.y - out[-1].row.y < 1.7 * pitch and not raw.rate:
                out[-1].name += " " + name
            continue
        if not raw.name and not (raw.amount and (raw.cartons or raw.qty or raw.pieces)):
            if out and not raw.name:
                return out, i  # a sum without a label
            continue
        raw.score = min([c.score for c in used] or [0.0])
        pitch = min(pitch or 1e9, row.y - out[-1].row.y) if out else max(row.y - rows[start].y, size)
        out.append(raw)
        _follow(columns, placed, size)
    return out, len(rows)


def _follow(columns: list[Column], placed: dict[int, list[Cell]], size: float) -> None:
    known = {}
    for k, cells in placed.items():
        d = columns[k].distance(cells[0] if columns[k].kind == "name" else cells[-1])[1]
        if abs(d) < 1.2 * size:
            known[k] = 0.6 * d
    if not known:
        return
    ks = sorted(known)
    for k, c in enumerate(columns):
        left = max((j for j in ks if j <= k), default=ks[0])
        right = min((j for j in ks if j >= k), default=ks[-1])
        c.shift += known[left] if left == right else known[left] + (known[right] - known[left]) * (k - left) / (right - left)


BASES = ("pieces", "cartons", "qty", "dozen")


def _units(r: _Raw, basis: str, plus: str) -> float | None:
    """How many units the rate is multiplied with. `plus`: what the 2 in `10+2` means."""
    pack = r.pack or pack_in_name(r.name)
    cartons, extra = (r.cartons[0], r.cartons[1]) if r.cartons else (r.qty[0], r.qty[1]) if r.qty and r.qty[2] == "carton" else (None, None)
    loose = (r.loose or 0) + (extra or 0 if plus == "loose" else 0)
    if basis == "cartons":
        return cartons + (loose / pack if pack else 0) if cartons is not None else None
    if basis == "qty":
        return float(r.qty[0]) if r.qty else None
    pieces: float | None = r.pieces
    if r.qty and r.qty[2] == "piece":
        pieces = r.qty[0]
    if r.qty and r.qty[2] == "dozen":
        pieces = r.qty[0] * 12
    if pieces is None and cartons is not None and pack:
        pieces = cartons * pack + loose
    if pieces is None and r.loose and cartons is None:
        pieces = r.loose
    return pieces if basis == "pieces" or pieces is None else pieces / 12


def _agrees(r: _Raw, units: float | None) -> tuple[float, float | None, float] | None:
    """Finds readings of rate and amount that fit the quantity: (rate, amount, discount)."""
    if units is None or not r.rate or not (r.amount or r.gross):
        return None
    for rate in r.rate:
        gross = units * rate
        less = [gross * r.percent / 100] if r.percent else []
        less += r.discount + [0.0]
        for amount, target in [(a, a) for a in r.amount] + [(None, g) for g in r.gross]:
            room = max(1.0, 0.0015 * abs(target))
            for cut, tax in itertools.product(less if amount is not None else [0.0], [0.0, *r.tax] if amount is not None else [0.0]):
                if abs(gross - cut + tax - target) <= room:
                    return rate, amount if amount is not None else (r.amount or [target])[0], cut
    return None


def _understand(raws: Sequence[_Raw], hint: str | None) -> list[Line]:
    """Chooses the meaning of quantity and rate that makes most lines add up."""
    fits = {(b, p): sum(_agrees(r, _units(r, b, p)) is not None for r in raws) for b in BASES for p in ("loose", "free")}
    order = sorted(fits, key=lambda k: (fits[k], k[0] == hint, k[0] != "qty", k[1] == "loose", -BASES.index(k[0])), reverse=True)
    lines = []
    for r in raws:
        chosen = next((k for k in order if fits[k] and _agrees(r, _units(r, *k))), order[0])
        lines.append(_line(r, *chosen))
    return lines


def _spot(words: Sequence[Word]) -> dict[str, Any] | None:
    """The corners of a row on the paper, also when the photo leans."""
    have = [w for w in words if len(w.spot) == 8]
    if not have:
        return None
    a, b = have[0].spot, have[-1].spot
    return {"page": have[0].page, "at": [*a[:2], *b[2:6], *a[6:]]}


def _paisa(value: float | None) -> int | None:
    return None if value is None else round(value * 100)


def _line(r: _Raw, basis: str, plus: str) -> Line:
    pack = r.pack or pack_in_name(r.name)
    out = Line(raw=r.row.text, description=r.name, pack=pack, spot=_spot(r.row.words))
    counted = r.cartons or (r.qty if r.qty and r.qty[2] == "carton" else None)
    if counted:
        out.cartons = counted[0]
        out.loose = r.loose or 0
        if counted[1] is not None:
            if plus == "loose":
                out.loose += counted[1]
            elif pack:
                out.loose += counted[1] * pack  # free cartons
    elif r.pieces is not None or (r.qty and r.qty[2] in ("piece", "dozen")):
        n = r.pieces if r.pieces is not None else r.qty[0] * (12 if r.qty[2] == "dozen" else 1)  # type: ignore[index]
        out.cartons, out.loose = divmod(n, pack) if pack else (None, n)
    elif r.qty:
        out.quantity = r.qty[0]
    out.loose += r.bonus
    if counted and r.pieces and pack and out.cartons is not None and r.pieces != out.cartons * pack + out.loose - r.bonus and not out.loose:
        rest = r.pieces - out.cartons * pack
        if 0 < rest < pack:
            out.loose += rest  # `Cartons 38, Total Pcs 2,741`
    fit = _agrees(r, _units(r, basis, plus))
    rate, amount, cut = fit if fit else (r.rate[0] if r.rate else None, r.amount[0] if r.amount else None, 0.0)
    out.rate_paisa, out.amount_paisa, out.discount_paisa = _paisa(rate), _paisa(amount), _paisa(cut) or 0
    out.rate_per = {"pieces": "piece", "cartons": "carton", "qty": "unknown", "dozen": "piece"}[basis]
    if basis == "dozen" and rate is not None:
        out.rate_per, out.rate_paisa = ("carton", round(rate * 100 * pack / 12)) if pack else ("piece", round(rate * 100 / 12))
    if basis == "qty" and out.quantity is None:
        out.rate_per = "piece" if out.cartons is None else "carton"
    out.adds_up = fit is not None if r.rate and (r.amount or r.gross) else None
    out.confidence = max(r.score, 0.97) if fit else r.score * (0.8 if out.adds_up is None else 0.5)
    return out


TIMES = re.compile(r"(?i)([\d,.]+)\s*([a-z]{2,8})?\.?\s*[x×@*]\s*(?:rs\.?\s*)?([\d,.]+)\s*(?:=|rs\.?)?\s+(?:rs\.?\s*)?([\d,.]+)\s*(?:/-)?$")


def _receipt(rows: Sequence[Row]) -> tuple[list[_Raw], int, int]:
    """Till receipts: `Soap 100g` and, beside or under it, `2 CTN x 2,976.00   5,952.00`."""
    out, first, last = [], len(rows), 0
    for i, row in enumerate(rows):
        m = TIMES.search(row.text)
        if not m:
            continue
        name, start = row.text[: m.start()].strip(" -:"), i
        if len(re.sub(r"[^A-Za-z\u0600-\u06FF]", "", name)) < 3 and i:
            name, start = rows[i - 1].text, i - 1
        unit = UNIT_OF.get((m[2] or "").lower())
        n = quantity(m[1])
        if n is None or _sum_kind(name) or (m[2] and not unit):
            continue
        r = _Raw(row, re.sub(r"^\d{1,3}[.)\s]+(?=[A-Za-z])", "", name), qty=(n[0], None, unit), rate=numbers(m[3]), amount=numbers(m[4]), score=min(w.score for w in row.words))
        if _agrees(r, float(n[0])):
            out.append(r)
            first, last = min(first, start), i + 1
    return out, first, last


def _headless(rows: Sequence[Row]) -> tuple[list[_Raw], int, int]:
    """No headings were found: rows with a name and at least two numbers whose product stands at the end."""
    out, first, last = [], len(rows), 0
    for i, row in enumerate(rows):
        cells = [c for c in row.cells(0.6)]
        values = [(c, numbers(c.text) or ([quantity(c.text)[0]] if quantity(c.text) else [])) for c in cells]  # type: ignore[index]
        nums = [(c, v) for c, v in values if v]
        name = " ".join(c.text for c, v in values if not v)
        if len(nums) < 3 or len(re.sub(r"[^A-Za-z\u0600-\u06FF]", "", name)) < 3 or _sum_kind(name):
            continue
        amount = nums[-1][1]
        for (qc, q), (_, rate) in itertools.combinations(nums[:-1], 2):
            r = _Raw(row, name, qty=quantity(qc.text) or (round(q[0]), None, None), rate=rate, amount=amount, score=min(c.score for c, _ in nums))
            if q[0] >= 1 and _agrees(r, float(q[0])):
                out.append(r)
                first, last = min(first, i), i + 1
                break
    return out, first, last


def parse(sheets: Sequence[Sheet]) -> Bill:
    bill = Bill(clarity=min((s.clarity for s in sheets), default=0.0), reader="ocr" if any(s.reader == "ocr" for s in sheets) else "text")
    after: list[Row] = []
    raws: list[_Raw] = []
    hint = None
    columns: list[Column] | None = None
    for n, sheet in enumerate(sheets):
        rows = rows_of(sheet.words)
        if not rows:
            continue
        found = find_table(rows)
        if found:
            start, columns = found
            kinds = {c.kind for c in columns}
            hint = "cartons" if "rate_carton" in kinds else "dozen" if "rate_dozen" in kinds else "pieces" if kinds & {"pieces", "pack", "loose"} else hint
            lines, end = _read_table(rows, start, columns)
            raws += lines
            top, rest = rows[:start], rows[end:]
        else:
            lines, start, end = max(_receipt(rows), _headless(rows), key=lambda found: len(found[0]))
            raws += lines
            top, rest = (rows[:start], rows[end:]) if lines else (rows, rows)
        if n == 0:
            _top(bill, top, sheet)
        after += rest
    bill.lines = _understand(raws, hint)
    _sums(bill, after)
    if bill.date is None:
        found_dates = [d for r in after for d in dates(r.text)]
        bill.date = found_dates[0] if found_dates else None
    return bill


def _top(bill: Bill, rows: Sequence[Row], sheet: Sheet) -> None:
    text = "\n".join(r.text for r in rows)
    bill.phones = phones(text)
    bill.number = bill_number(rows)
    labelled = [d for r in rows if re.search(r"(?i)\bdate|dated\b", r.text) and not re.search(r"(?i)\bdue\b", r.text) for d in dates(r.text)]
    everywhere = [d for r in rows if not re.search(r"(?i)\bdue\b", r.text) for d in dates(r.text)]
    bill.date = (labelled or everywhere or [None])[0]
    names = []
    for r in rows[:12]:
        for c in r.cells(1.5):
            t = c.text.strip(" .:-|")
            if CUSTOMER.match(t):
                break
            letters = len(re.sub(r"[^A-Za-z\u0600-\u06FF]", "", t))
            if letters >= 4 and not TITLE.match(t) and not re.search(r"(?i)\b(date|invoice|bill|memo|no\.?|ntn|strn|ph|phone|tel|mob|cell|page|time)\b\s*[:#.]?", t) and not PHONE.search(t):
                names.append((median(w.height for w in c.words), -r.y, t))
    bill.top = [t for *_, t in names]
    if names:
        tallest = max(h for h, *_ in names)
        bill.supplier = max((x for x in names if x[0] >= 0.85 * tallest), key=lambda x: x[1])[2]


def _sums(bill: Bill, rows: Sequence[Row]) -> None:
    found: dict[str, list[tuple[str, list[float], float]]] = {}
    for r in rows:
        pair = _label_and_number(r)
        kind = _sum_kind(pair[0]) if pair else None
        if pair and kind and kind != "ignore":
            found.setdefault(kind, []).append(pair)
    lines = bill.lines_paisa
    pick = lambda kind: [round(v * 100) for _, vs, _ in found.get(kind, [])[:1] for v in vs]  # noqa: E731
    discounts, taxes, others = pick("discount") + [0], [round(v * 100) for _, vs, _ in found.get("tax", []) for v in vs[:1]], pick("other") + [0]
    tax_options = sorted({sum(c) for n in range(len(taxes) + 1) for c in itertools.combinations(taxes[:4], n)}, reverse=True) or [0]
    totals = sorted(found.get("total", []), key=lambda t: not STRONG.search(t[0]))
    subtotal = pick("subtotal")
    if subtotal:
        bill.subtotal_paisa = next((s for s in subtotal if abs(s - lines) <= 200), subtotal[0])
    complete = bool(bill.lines) and all(x.amount_paisa is not None for x in bill.lines)
    room = max(200, 0.0002 * lines)
    for _, vs, _ in totals:
        for v in vs:
            total = round(v * 100)
            for cut, tax, other in itertools.product(discounts, tax_options, others):
                if complete and abs(lines - cut + tax + other - total) <= room:
                    bill.total_paisa, bill.discount_paisa, bill.tax_paisa, bill.other_paisa, bill.adds_up = total, cut, tax, other, True
                    return
    if totals:
        bill.total_paisa = round(totals[0][1][0] * 100)
        bill.discount_paisa, bill.tax_paisa, bill.other_paisa = discounts[0], tax_options[0], others[0]
        bill.adds_up = False if complete else None


def summary(bill: Bill) -> dict[str, Any]:
    """For the record: what was read, before anyone touched it."""
    return {"supplier": bill.supplier, "phones": bill.phones, "number": bill.number, "date": bill.date and bill.date.isoformat(), "total_paisa": bill.total_paisa, "adds_up": bill.adds_up,
            "clarity": round(bill.clarity, 3), "lines": [{k: v for k, v in vars(x).items() if v is not None and k != "spot"} for x in bill.lines]}
