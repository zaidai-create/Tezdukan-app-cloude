"""Finds days and times in what people write: English, Roman Urdu and Urdu.

    "kal 3 baje", "yesterday evening", "پچھلے 7 دن", "24/12", "last week", "5 days ago"

Whatever is understood is taken out of the text, so the rest can be searched for names."""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any
from zoneinfo import ZoneInfo

DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
MONTHS = (("jan", "january", "جنوری"), ("feb", "february", "فروری"), ("mar", "march", "مارچ"), ("apr", "april", "اپریل"), ("may", "may", "مئی"), ("jun", "june", "جون"), ("jul", "july", "جولائی"),
          ("aug", "august", "اگست"), ("sep", "sept", "september", "ستمبر"), ("oct", "october", "اکتوبر"), ("nov", "november", "نومبر"), ("dec", "december", "دسمبر"))
DAYS = (("monday", "mon", "peer", "pir", "somwar", "پیر", "سوموار"), ("tuesday", "tue", "mangal", "منگل"), ("wednesday", "wed", "budh", "budhwar", "بدھ"), ("thursday", "thu", "jumerat", "jumeraat", "جمعرات"),
        ("friday", "fri", "juma", "jumma", "jummah", "جمعہ", "جمعے"), ("saturday", "sat", "sanichar", "haftay ko", "hafte ko", "ہفتے کو", "سنیچر"), ("sunday", "sun", "itwar", "اتوار"))
# Part of the day: (first hour, last hour)
PARTS = {"morning": (6, 12), "subah": (6, 12), "subha": (6, 12), "صبح": (6, 12), "afternoon": (12, 17), "dopahar": (12, 16), "dopehar": (12, 16), "دوپہر": (12, 16), "evening": (16, 21), "shaam": (16, 21), "sham": (16, 21),
         "شام": (16, 21), "night": (20, 30), "raat": (20, 30), "رات": (20, 30)}


@dataclass(frozen=True)
class Span:
    a: dt.datetime
    b: dt.datetime
    # "moment": a certain time of day. "day": one whole day or part of it. "days": several days.
    kind: str

    @property
    def middle(self) -> dt.datetime:
        return self.a + (self.b - self.a) / 2


def _any(words: Any) -> str:
    return "|".join(sorted((re.escape(w) for w in words), key=len, reverse=True))


W = r"(?<![\w\u0600-\u06FF])"
E = r"(?![\w\u0600-\u06FF])"


def tidy(text: str) -> str:
    return re.sub(r"\s+", " ", text.translate(DIGITS).lower().replace("ي", "ی").replace("ك", "ک")).strip()


def find(text: str, site: Mapping[str, Any], now: dt.datetime | None = None) -> tuple[Span | None, str]:
    """(the time that is meant, the text without it)"""
    zone = ZoneInfo(site["timezone"])
    here = (now or dt.datetime.now(dt.UTC)).astimezone(zone)
    today = here.date()
    left = tidy(text)
    first: dt.date | None = None
    last: dt.date | None = None

    def take(pattern: str, use: Callable[[re.Match[str]], tuple[dt.date, dt.date] | None]) -> bool:
        nonlocal left, first, last
        for m in re.finditer(W + pattern + E, left):
            found = use(m)
            if found:
                first, last = found
                left = (left[: m.start()] + " " + left[m.end() :]).strip()
                return True
        return False

    def one(day: dt.date) -> tuple[dt.date, dt.date]:
        return day, day

    def back(n: int) -> dt.date:
        return today - dt.timedelta(days=n)

    # A stretch of hours up to now.
    m = re.search(W + r"(?:last|past|pichle|pichhle|پچھلے)\s+(?:(\d{1,2})\s+)?(?:hours?|ghantay|ghante|ghanta|گھنٹے|گھنٹہ)" + E, left)
    if m:
        span = Span(here - dt.timedelta(hours=int(m.group(1) or 1)), here, "moment")
        return _utc(span), (left[: m.start()] + " " + left[m.end() :]).strip()

    monday = back(today.weekday())
    month = today.replace(day=1)
    month_names = _any(n for names in MONTHS for n in names)
    _ = (
        take(r"(\d{4})-(\d{1,2})-(\d{1,2})", lambda m: _day(int(m[1]), int(m[2]), int(m[3])))
        or take(r"(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?", lambda m: _date(int(m[1]), int(m[2]), m[3], today))
        or take(rf"(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({month_names})(?:\s+(\d{{4}}))?", lambda m: _date(int(m[1]), _month(m[2]), m[3], today))
        or take(rf"({month_names})\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:\s+(\d{{4}}))?", lambda m: _date(int(m[2]), _month(m[1]), m[3], today))
        or take(r"(?:last|past|pichle|pichhle|guzishta|پچھلے|گزشتہ)\s+(\d{1,3})\s+(?:days?|din|dino|dinon|roz|دن|دنوں|روز)", lambda m: (back(int(m[1]) - 1), today))
        or take(r"(\d{1,3})\s+(?:days?\s+ago|din\s+(?:pehle|pehlay|phele)|دن\s+پہلے)", lambda m: one(back(int(m[1]))))
        or take(r"(?:day before yesterday|parso|parson|parsoon|پرسوں)", lambda m: one(back(2)))
        or take(r"(?:yesterday|kal|کل|گزشتہ روز)", lambda m: one(back(1)))
        or take(r"(?:today|aaj|aj|آج)", lambda m: one(today))
        or take(r"(?:last week|pichle haft[ae]y?|pichhle haft[ae]y?|پچھلے ہفتے|گزشتہ ہفتے)", lambda m: (monday - dt.timedelta(days=7), monday - dt.timedelta(days=1)))
        or take(r"(?:this week|is haft[ae]y?|اس ہفتے)", lambda m: (monday, today))
        or take(r"(?:last month|pichle mahin[ae]y?|pichhle mahin[ae]y?|پچھلے مہینے|گزشتہ ماہ|پچھلے ماہ)", lambda m: ((month - dt.timedelta(days=1)).replace(day=1), month - dt.timedelta(days=1)))
        or take(r"(?:this month|is mahin[ae]y?|اس مہینے|اس ماہ)", lambda m: (month, today))
        or take(rf"(?:last\s+|on\s+|pichle\s+|پچھلے\s+)?({_any(n for names in DAYS for n in names)})(?:\s+ko|\s+کو)?", lambda m: one(_weekday(m[1], today)))
    )

    hour = _hour(left, here if first in (None, today) and last in (None, today) else None)
    if hour:
        minutes, exact, left = hour
        day = first or (today if minutes <= here.hour * 60 + here.minute else back(1))
        middle = dt.datetime.combine(day, dt.time(), zone) + dt.timedelta(minutes=minutes)
        room = dt.timedelta(minutes=15 if exact else 30)
        return _utc(Span(middle - room, middle + room, "moment")), left
    part = re.search(W + rf"(?:in the\s+|at\s+)?({_any(PARTS)})(?:\s+ko|\s+کو|\s+mein|\s+میں)?" + E, left)
    if part and (first is None or first == last):
        a, b = PARTS[part[1]]
        start = dt.datetime.combine(first or today, dt.time(), zone)
        if first is None and start + dt.timedelta(hours=a) > here:
            start -= dt.timedelta(days=1)
        left = (left[: part.start()] + " " + left[part.end() :]).strip()
        return _utc(Span(start + dt.timedelta(hours=a), start + dt.timedelta(hours=b), "day")), left
    if first is None or last is None:
        return None, left
    first, last = min(first, last), max(first, last)
    end = dt.datetime.combine(last + dt.timedelta(days=1), dt.time(), zone)
    return _utc(Span(dt.datetime.combine(first, dt.time(), zone), end, "day" if first == last else "days")), left


def _hour(text: str, here: dt.datetime | None) -> tuple[int, bool, str] | None:
    """(minutes after midnight, whether minutes were given, rest of the text)"""
    morning, late = (rf"(?:{_any(words)})" for words in (("subah", "subha", "صبح", "morning"), ("raat", "رات", "night", "shaam", "sham", "شام", "evening", "dopahar", "dopehar", "دوپہر", "afternoon")))
    m = re.search(W + rf"(?:at\s+|around\s+)?(?:({morning})\s+|({late})\s+)?(\d{{1,2}})(?::(\d{{2}}))?\s*(am|pm|a\.m\.|p\.m\.|baje|bajay|bjy|بجے|o'?clock)(?:\s+(?:ke qareeb|ko|کو|کے قریب))?" + E, text)
    if m is None:
        m = re.search(W + r"(?:at\s+|around\s+)?()()(\d{1,2}):(\d{2})()" + E, text)
    if m is None:
        return None
    h, minute, mark = int(m[3]), int(m[4] or 0), (m[5] or "").replace(".", "")
    if h > 24 or minute > 59:
        return None
    if mark == "pm" or (m[2] and h < 12 and not (m[2] in ("raat", "رات", "night") and h < 6)):
        h = h if h >= 12 else h + 12
    elif mark == "am" or m[1] or m[2]:
        h = 0 if h == 12 else h
    elif h < 8 and mark and mark not in ("am",):
        h += 12  # "3 baje" in a warehouse is the afternoon
    left = (text[: m.start()] + " " + text[m.end() :]).strip()
    return h * 60 + minute, bool(m[4]), left


def _utc(s: Span) -> Span:
    return Span(s.a.astimezone(dt.UTC), s.b.astimezone(dt.UTC), s.kind)


def _day(y: int, m: int, d: int) -> tuple[dt.date, dt.date] | None:
    try:
        day = dt.date(y, m, d)
    except ValueError:
        return None
    return day, day


def _date(d: int, m: int, y: str | None, today: dt.date) -> tuple[dt.date, dt.date] | None:
    year = today.year if y is None else int(y) + (2000 if len(y) == 2 else 0)
    found = _day(year, m, d)
    # Without a year the last such day is meant, not one in the future.
    if found and y is None and found[0] > today:
        found = _day(year - 1, m, d)
    return found


def _month(name: str) -> int:
    return next(i for i, names in enumerate(MONTHS, 1) if name in names)


def _weekday(name: str, today: dt.date) -> dt.date:
    wanted = next(i for i, names in enumerate(DAYS) if name in names)
    return today - dt.timedelta(days=(today.weekday() - wanted) % 7)
