"""One search for everything: a label code, a bill number, a product, a person, a day, a time.

    "C-000123-4"   "soap yesterday"   "bill 4521"   "kal 3 baje gate"   "Karachi Traders last week"

The answer is the things that were meant, and what happened to them, each with its video."""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path
from typing import Any

from ..db import Database, Row, Tx
from . import proof, when
from .reports import site_of
from .tell import events, way_text
from .wording import clock_text

Db = Database | Tx
CODE = re.compile(r"\b([crdi])[\s-]*0*(\d{1,7})(?:[\s-]*(\d))?\b", re.I)
TABLE = {"c": "carton", "r": "receiving", "d": "dispatch", "i": "invoice"}


@dataclass
class Hit:
    type: str
    id: str
    name: str
    score: float = 1.0
    extra: Row = field(default_factory=dict)

    def view(self) -> Row:
        return {"type": self.type, "id": self.id, "name": self.name, **self.extra}


# --- names inside a sentence ---------------------------------------------------------------------------


def words(text: str) -> list[str]:
    """Urdu letters without the Urdu comma, question mark and full stop, which stand between them."""
    return re.findall(r"[a-z0-9]+(?:\.[0-9]+)?|[\u0620-\u06D3\u06D5-\u06FF]+", when.tidy(text))


def alike(a: str, b: str) -> float:
    """1 for the same word, less for a small slip of the finger, 0 for another word."""
    if a == b:
        return 1.0
    if a.isdigit() or b.isdigit() or min(len(a), len(b)) < 4:
        return 0.9 if a.rstrip("s") == b.rstrip("s") and min(len(a), len(b)) > 2 else 0.0
    if a.startswith(b) or b.startswith(a):
        return 0.9
    ratio = SequenceMatcher(None, a, b).ratio()
    return ratio if ratio >= 0.8 else 0.0


# Letters by sound, vowels left out: "کراچی ٹریڈرز" and "Karachi Traders" both become "krc trdrs".
SOUND = str.maketrans({"ب": "b", "پ": "p", "ت": "t", "ٹ": "t", "ط": "t", "ث": "s", "س": "s", "ص": "s", "ز": "s", "ذ": "s", "ض": "s", "ظ": "s", "ژ": "s", "ج": "j", "چ": "c", "ح": "h", "ہ": "h", "ھ": "", "خ": "k", "د": "d", "ڈ": "d",
                       "ر": "r", "ڑ": "r", "ش": "x", "ف": "f", "ق": "k", "ک": "k", "گ": "g", "غ": "g", "ل": "l", "م": "m", "ن": "n", "ں": "n", "و": "", "ی": "", "ے": "", "ا": "", "آ": "", "ع": "", "ء": "", "ئ": "", "ؤ": ""})
SPELT = (("tion", "xn"), ("sch", "x"), ("sh", "x"), ("ch", "c"), ("kh", "k"), ("gh", "g"), ("ph", "f"), ("th", "t"), ("dh", "d"), ("bh", "b"), ("jh", "j"), ("ck", "k"), ("q", "k"), ("z", "s"), ("v", ""), ("w", ""), ("y", ""))
# Words in the names of firms that name nobody on their own.
GENERIC = frozenset(["store", "stores", "traders", "trader", "trading", "brothers", "bros", "sons", "company", "co", "enterprises", "enterprise", "general", "mart", "shop", "center", "centre", "and", "wholesale", "wholesalers", "distributors", "distributor", "agency", "agencies", "industries", "foods", "group", "the", "new", "al"])


@lru_cache(maxsize=20000)
def sound(word: str) -> str:
    """The consonants of a word as they are spoken, the same for both ways of writing."""
    word = re.sub(r"(.)\1+", r"\1", word.replace("xc", "x"))
    if word[:1] >= "\u0600":
        return word.translate(SOUND)
    out = word.replace("x", "ks")
    out = re.sub(r"c(?!h)", "k", out)
    for a, b in SPELT:
        out = out.replace(a, b)
    return re.sub(r"[aeiou]", "", out)


@lru_cache
def goods() -> dict[str, frozenset[str]]:
    """Other everyday words for the same thing: "chai" for "tea"."""
    out: dict[str, set[str]] = {}
    for line in (Path(__file__).parent / "goods.txt").read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            same = {w for x in line.split(",") if len(w := " ".join(words(x)).strip()) and " " not in w}
            for w in same:
                out.setdefault(w, set()).update(same)
    return {w: frozenset(s) for w, s in out.items()}


def close(asked: str, name: str) -> float:
    """How well one word asked for fits one word of a name: spelling, another word for it, or the sound."""
    if a := alike(asked, name):
        return a
    if name in goods().get(asked, ()):
        return 0.95
    if (asked[:1] >= "\u0600") != (name[:1] >= "\u0600") and min(len(asked), len(name)) >= 3 and len(s := sound(asked)) >= 2 and s == sound(name):
        return 0.88 if len(s) >= 3 else 0.8
    return 0.0


NAMED = """
select 'product' as type, id::text, name || coalesce(' ' || brand, '') as name, name || ' ' || coalesce(brand, '') || ' ' || coalesce(category, '') as words from wi.product where active
union all select 'product', a.product_id::text, p.name || coalesce(' ' || p.brand, ''), a.text_norm from wi.product_alias a join wi.product p on p.id = a.product_id and p.active
union all select 'supplier', id::text, name, name from wi.supplier union all select 'customer', id::text, name, name from wi.customer
union all select 'person', id::text, name, name from wi.person where active union all select 'zone', id::text, name, name from wi.zone where active union all select 'camera', id::text, name, name from wi.camera"""


class Index:
    """The names of all things, ready to be looked for in a sentence."""

    def __init__(self, db: Db):
        self.things = [(r["type"], r["id"], r["name"], words(r["words"])) for r in db.all(NAMED)]
        self.by_word: dict[str, set[int]] = {}
        for i, (_, _, _, own) in enumerate(self.things):
            for w in own:
                self.by_word.setdefault(w, set()).add(i)
        self._near: dict[str, dict[str, float]] = {}

    def near(self, asked: str) -> dict[str, float]:
        """Words in names that are like this one."""
        if asked not in self._near:
            self._near[asked] = {w: a for w in self.by_word if (a := close(asked, w))}
        return self._near[asked]

    def known(self, asked: Sequence[str]) -> bool:
        return any(self.near(w) for w in asked if not w.isdigit())

    def match(self, asked: Sequence[str], types: Sequence[str] = (), least: float = 0.72) -> list[Hit]:
        """Things whose name fits these words, best first. Every word asked for should be in the name."""
        near = [self.near(w) for w in asked]
        best: dict[tuple[str, str], Hit] = {}
        for i in {i for n in near for w in n for i in self.by_word[w]}:
            type_, key, name, own = self.things[i]
            if (types and type_ not in types) or not any(o not in GENERIC for n in near for o in own if o in n):
                continue
            score = sum(max((n.get(o, 0.0) for o in own), default=0.0) for n in near) / len(near) - 0.02 * abs(len(own) - len(asked))
            if score >= least and ((type_, key) not in best or score > best[type_, key].score):
                best[type_, key] = Hit(type_, key, name, score)
        return sorted(best.values(), key=lambda h: (-h.score, h.name))

    def joined(self, tokens: Sequence[str]) -> list[str]:
        """"sun silk" and "بسم اللہ" are one word in a name, so they become one here."""
        out: list[str] = []
        for t in tokens:
            if out and len(out[-1]) + len(t) >= 6 and not self.near(out[-1]) and not self.near(t) and max(self.near(out[-1] + t).values(), default=0) >= 0.88:
                out[-1] += t
            else:
                out.append(t)
        return out

    def inside(self, tokens: Sequence[str], may_start: Callable[[int, str], bool], longest: int = 6) -> list[Hit]:
        """Names somewhere in a sentence, longest first. Of the names that fit equally well all are kept:
        "soap" can mean five soaps."""
        out: list[Hit] = []
        used: set[int] = set()
        for n in range(min(longest, len(tokens)), 0, -1):
            for a in range(len(tokens) - n + 1):
                here = range(a, a + n)
                if used & set(here) or not any(may_start(i, tokens[i]) for i in here) or all(t.isdigit() for t in tokens[a : a + n]):
                    continue
                found = self.match(tokens[a : a + n], (), 0.72 if n == 1 else 0.86)
                if n > 1 and found and not self._each_counts(tokens[a : a + n], found[0]):
                    continue
                if found:
                    out += [h for h in found if h.type == found[0].type and h.score >= found[0].score - 0.12][:40]
                    used |= set(here)
        return out

    def _each_counts(self, asked: Sequence[str], h: Hit) -> bool:
        """"soap kal" must not match "Soap" only because one of two words fits."""
        own = {o for t, k, _, names in self.things if (t, k) == (h.type, h.id) for o in names}
        return all(any(o in own for o in self.near(w)) for w in asked)


def named(db: Db, asked: Sequence[str], types: Sequence[str] = (), least: float = 0.72) -> list[Hit]:
    return Index(db).match(asked, types, least) if asked else []


def coded(db: Db, text: str) -> list[Hit]:
    """Cartons, deliveries, dispatches and bills by the code printed on them."""
    out = []
    for m in CODE.finditer(when.tidy(text)):
        kind = TABLE[m[1].lower()]
        if kind == "carton":
            row = db.one("select id::text, code from wi.carton where code like 'C-' || lpad(%s, 6, '0') || '-%%'", (m[2],))
        else:
            row = db.one(f"select id::text, code from wi.{kind} where code = wi.code(%s, %s::bigint)", (m[1].upper(), m[2]))
        if row:
            out.append(Hit(kind, row["id"], row["code"]))
    return out


def bills_by_number(db: Db, text: str) -> list[Hit]:
    norm = [w for w in {re.sub(r"[^A-Z0-9]", "", w.upper()) for w in re.findall(r"[\w/.-]*\d[\w/.-]*", when.tidy(text))} if len(w) >= 2]
    sql = """select i.id::text, coalesce(i.number, i.code) as name, s.name as supplier from wi.invoice i left join wi.supplier s on s.id = i.supplier_id
              where i.state <> 'cancelled' and i.number_norm {} any(%s) order by i.created_at desc limit 20"""
    rows = db.all(sql.format("="), (norm,)) if norm else []
    if norm and not rows:  # people say "bill 77" for KT-0077
        rows = db.all(sql.format("like"), ([f"%{x}" for x in norm if sum(c.isdigit() for c in x) >= 2],))
    return [Hit("invoice", r["id"], r["name"], 1.0, {"about": r["supplier"]}) for r in rows]


# --- the search box --------------------------------------------------------------------------------------


def search(db: Db, text: str, lang: str = "en", now: dt.datetime | None = None, limit: int = 60) -> Row:
    """Things that fit the words, and what happened to them in the time that was named."""
    site = site_of(db)
    span, rest = when.find(text, site, now)
    hits = coded(db, rest)
    rest = CODE.sub(" ", rest)
    asked = [w for w in words(rest) if w not in FILLER]
    hits += [h for h in bills_by_number(db, " ".join(asked)) if h.id not in {x.id for x in hits}]
    numbers = {h.name.lower() for h in hits}
    rest_words = [w for w in asked if w not in numbers]
    if rest_words and not (hits and all(w.isdigit() for w in rest_words)):
        hits += named(db, rest_words)[:12]
    if not hits and len(asked) == 1 and asked[0].isdigit():
        hits += [Hit("carton", r["id"], r["code"]) for r in db.all("select id::text, code from wi.carton where code like %s order by updated_at desc limit 10", (f"%{asked[0]}%",))]
    for h in hits:
        h.extra |= _about(db, h)
    found = timeline(db, [(h.type, h.id) for h in hits], span, lang, site, limit) if hits or span else []
    return {"text": text, "hits": [h.view() for h in hits], "span": {"from": span.a, "to": span.b, "kind": span.kind} if span else None, "found": found,
            "cameras": db.all("select id, name from wi.camera where enabled order by name") if span and span.kind == "moment" else []}


FILLER = frozenset(["a", "an", "and", "at", "by", "for", "from", "in", "is", "it", "me", "my", "of", "on", "or", "please", "show", "the", "to", "video", "videos", "clip", "clips", "cctv", "camera", "footage", "recording", "find", "search", "carton", "cartons", "bill", "bills", "invoice", "number", "no", "dispatch", "delivery", "ka", "ke", "ki", "ko", "ne", "se", "mein", "main", "par", "wala", "wali", "dikhao", "dikha", "do", "karo", "hai", "tha", "thi", "the", "kya", "کا", "کے", "کی", "کو", "نے", "سے", "میں", "پر", "والا", "والی", "دکھاؤ", "دکھاو", "ہے", "تھا", "تھی", "کیا", "ویڈیو", "کارٹن", "بل"])


def _about(db: Db, h: Hit) -> Row:
    """One short fact that helps to choose the right one."""
    if h.type == "carton":
        return db.one("""select product_name || coalesce(' ' || brand, '') as about, state::text as state, pieces, place_name as place, place_from from wi.carton_now where id = %s""", (h.id,)) or {}
    if h.type == "product":
        return db.one("select pieces, bulk_cartons + labelled_cartons as cartons from wi.stock where product_id = %s", (h.id,)) or {}
    if h.type in ("receiving", "dispatch"):
        other = "supplier" if h.type == "receiving" else "customer"
        return db.one(f"select r.state::text as state, o.name as about from wi.{h.type} r left join wi.{other} o on o.id = r.{other}_id where r.id = %s", (h.id,)) or {}
    if h.type == "invoice":
        return db.one("select status as state, supplier_name as about from wi.invoice_status where id = %s", (h.id,)) or {}
    return {}


def timeline(db: Db, things: Sequence[tuple[str, str]], span: when.Span | None, lang: str, site: Row, limit: int = 60, oldest_first: bool = False) -> list[Row]:
    """Records and camera sightings about these things, in the order of time, each with its proof."""
    where, params = ["true"], []
    if things:
        where = ["exists (select 1 from unnest(%s::text[], %s::uuid[]) w(type, id) where w.type = e.subject_type and w.id = e.subject_id or exists (select 1 from wi.event_link l where l.event_id = e.id and l.type = w.type and l.id = w.id))"]
        params = [[t for t, _ in things], [i for _, i in things]]
        people = [i for t, i in things if t == "person"]
        if people:
            where = [f"({where[0]} or e.person_id = any(%s::uuid[]))"]
            params.append(people)
    if span:
        where.append("e.at >= %s and e.at < %s")
        params += [span.a, span.b]
    # Movements are told by their own rows below, with the pictures.
    where.append("e.kind not in ('movement_seen', 'question_answered', 'signed_in')")
    rows = [{**e, "type": "record"} for e in events(db, " and ".join(where), params, lang, site["timezone"], limit, oldest_first)]
    links = {(t, i) for t, i in things}
    links |= {(x["type"], str(x["id"])) for r in rows for x in r["links"] if x["type"] in ("carton", "dispatch", "receiving", "case")}
    files: list[Row] = []
    for t, i in links:
        files += proof.of(db, t, i) if t in ("carton", "dispatch", "receiving", "case") else []
    seen: set[Any] = set()
    proof.attach(rows, [f for f in files if f["kind"] in ("clip", "photo") and not (f["id"] in seen or seen.add(f["id"]))])
    rows += movements(db, things, span, lang, limit)
    rows.sort(key=lambda r: (r["at"], str(r["id"])), reverse=not oldest_first)
    return rows[:limit]


MOVEMENT_ROWS = """select m.id, m.started_at as at, m.ended_at, m.direction::text as direction, m.verdict::text as verdict, m.score, m.match_state, m.match_type, m.match_id, m.after_hours, m.carton_id, c.code as carton,
    f.name as from_zone, t.name as to_zone, p.name as person, m.person_from, m.cartons from wi.movement m left join wi.zone f on f.id = m.from_zone_id left join wi.zone t on t.id = m.to_zone_id
    left join wi.carton c on c.id = m.carton_id left join wi.person p on p.id = m.person_id"""


def movements(db: Db, things: Sequence[tuple[str, str]], span: when.Span | None, lang: str, limit: int = 60) -> list[Row]:
    where, params = ["m.verdict not in ('no', 'auto_no')"], []
    if things:
        by = {t: [i for k, i in things if k == t] for t in {k for k, _ in things}}
        parts = []
        for type_, sql in (("carton", "m.carton_id = any(%s::uuid[])"), ("person", "m.person_id = any(%s::uuid[])"), ("zone", "(m.from_zone_id = any(%s::uuid[]) or m.to_zone_id = any(%s::uuid[]))"),
                           ("camera", "exists (select 1 from wi.movement_view v where v.movement_id = m.id and v.camera_id = any(%s::uuid[]))"),
                           ("product", "m.carton_id in (select id from wi.carton where product_id = any(%s::uuid[]))")):
            if type_ in by:
                parts.append(sql)
                params += [by[type_]] * sql.count("%s")
        matched = [i for t in ("receiving", "dispatch", "case") for i in by.get(t, [])]
        if matched:
            parts.append("m.match_id = any(%s::uuid[])")
            params.append(matched)
        if not parts:
            return []
        where.append(f"({' or '.join(parts)})")
    if span:
        where.append("m.ended_at >= %s and m.started_at < %s")
        params += [span.a, span.b]
    rows = db.all(f"{MOVEMENT_ROWS} where {' and '.join(where)} order by m.started_at desc limit %s", [*params, limit])
    seen = proof.views(db, [r["id"] for r in rows])
    return [movement_view(r, seen.get(str(r["id"]), []), lang) for r in rows]


def movements_by_id(db: Db, ids: Sequence[Any], lang: str, site: Row) -> list[Row]:
    rows = db.all(f"{MOVEMENT_ROWS} where m.id = any(%s::uuid[]) order by m.started_at desc", ([str(i) for i in ids],))
    seen = proof.views(db, [r["id"] for r in rows])
    return [{**movement_view(r, seen.get(str(r["id"]), []), lang), "when": clock_text(r["at"], site["timezone"])} for r in rows]


def movement_view(r: Row, views: list[Row], lang: str) -> Row:
    return {**r, "type": "movement", "text": way_text(r["direction"], r["from_zone"], r["to_zone"], lang), "views": views}


def carton_story(db: Db, code_or_id: str, lang: str = "en") -> Row | None:
    """One carton's whole life: where it came from, every place, every piece taken, and where it went."""
    site = site_of(db)
    by_id = bool(re.fullmatch(r"[0-9a-f-]{36}", str(code_or_id)))
    c = db.one(f"""select n.*, s.name as supplier, r.code as receiving, r.verified_at, i.id as invoice_id, coalesce(i.number, i.code) as invoice, z.name as recorded_place, y.name as seen_place, k.name as seen_by
                     from wi.carton_now n left join wi.supplier s on s.id = n.supplier_id left join wi.receiving r on r.id = n.receiving_id left join wi.invoice i on i.id = r.invoice_id
                     left join wi.zone z on z.id = n.zone_id left join wi.zone y on y.id = n.seen_zone_id left join wi.camera k on k.id = n.seen_camera
                    where {'n.id = %s::uuid' if by_id else 'n.code = wi.label_clean(%s)'}""", (code_or_id,))
    if c is None:
        return None
    c.pop("tag", None)
    went = db.one("""select d.id, d.code, d.closed_at, u.name as customer from wi.dispatch_load l join wi.dispatch d on d.id = l.dispatch_id left join wi.customer u on u.id = d.customer_id
                      where l.carton_id = %s and l.undone_at is null and d.state <> 'cancelled' order by l.loaded_at desc limit 1""", (c["id"],))
    contents = db.all("""select p.id, p.name || coalesce(' ' || p.brand, '') as name, b.pieces from wi.balance b join wi.product p on p.id = b.product_id where b.account = 'carton' and b.carton_id = %s and b.pieces > 0 order by b.pieces desc""", (c["id"],))
    places = db.all("""select z.name as place, max(s.at) as last, min(s.at) as first, count(*)::int as times, c.name as camera from wi.tag_sighting s left join wi.zone z on z.id = s.zone_id join wi.camera c on c.id = s.camera_id
                        where s.carton_id = %s group by 1, 5 order by last desc limit 12""", (c["id"],))
    return {**c, "contents": contents, "dispatch": went, "sightings": places, "story": timeline(db, [("carton", str(c["id"]))], None, lang, site, 200, oldest_first=True)}


__all__ = ["Hit", "Index", "carton_story", "coded", "movements", "movements_by_id", "named", "search", "timeline", "words"]
