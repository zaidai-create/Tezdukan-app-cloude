"""Days and times as people write them, in three ways of writing."""

from __future__ import annotations

import datetime as dt
from zoneinfo import ZoneInfo

import pytest

from wi.core.when import find

SITE = {"timezone": "Asia/Karachi"}
KARACHI = ZoneInfo("Asia/Karachi")
NOW = dt.datetime(2026, 12, 23, 16, 30, tzinfo=KARACHI)  # a Wednesday afternoon


def at(day, hour=0, minute=0, month=12, year=2026):
    return dt.datetime(year, month, day, tzinfo=KARACHI) + dt.timedelta(hours=hour, minutes=minute)


@pytest.mark.parametrize(("text", "first", "last"), [
    ("which cartons arrived today?", 23, 23), ("aaj kya aya", 23, 23), ("آج کتنے کارٹن آئے؟", 23, 23), ("what happened yesterday", 22, 22), ("kal kya hua", 22, 22), ("کل کیا ہوا", 22, 22),
    ("parso ki dispatch", 21, 21), ("پرسوں", 21, 21), ("3 days ago", 20, 20), ("3 din pehle", 20, 20), ("last 7 days", 17, 23), ("pichle 7 din", 17, 23), ("پچھلے ۷ دن", 17, 23),
    ("this week", 21, 23), ("is hafte", 21, 23), ("last week", 14, 20), ("pichle hafte", 14, 20), ("پچھلے ہفتے", 14, 20), ("this month", 1, 23), ("is mahine ka hisab", 1, 23),
    ("on monday", 21, 21), ("peer ko kya hua", 21, 21), ("friday", 18, 18), ("جمعہ کو", 18, 18), ("5/12", 5, 5), ("05-12-2026", 5, 5), ("5 december", 5, 5), ("dec 5th", 5, 5), ("5 دسمبر", 5, 5), ("2026-12-05", 5, 5),
])
def test_days(text, first, last):
    span, _ = find(text, SITE, NOW)
    assert span and (span.a, span.b) == (at(first), at(last + 1)) and span.kind == ("day" if first == last else "days")


def test_a_day_later_in_the_year_means_last_year():
    span, _ = find("28 december", SITE, NOW)
    assert span and span.a == at(28, year=2025)


@pytest.mark.parametrize(("text", "middle"), [
    ("yesterday 3 pm", at(22, 15)), ("kal 3 baje", at(22, 15)), ("کل 3 بجے", at(22, 15)), ("کل شام ۵ بجے", at(22, 17)), ("subah 9 baje", at(23, 9)), ("raat 10 baje", at(22, 22)), ("kal raat 2 baje", at(22, 2)),
    ("5/12 at 14:35", at(5, 14, 35)), ("11:20", at(23, 11, 20)), ("5 pm", at(22, 17)), ("dopahar 2 baje", at(23, 14)), ("yesterday 9 am", at(22, 9)),
])
def test_times(text, middle):
    span, _ = find(text, SITE, NOW)
    assert span and span.kind == "moment" and span.middle == middle


def test_parts_of_the_day_and_hours():
    assert (find("yesterday evening", SITE, NOW)[0].a, find("kal shaam", SITE, NOW)[0].b) == (at(22, 16), at(22, 21))
    assert find("kal raat ko", SITE, NOW)[0].b == at(23, 6)
    span = find("last hour", SITE, NOW)[0]
    assert (span.a, span.b) == (at(23, 15, 30), at(23, 16, 30))


@pytest.mark.parametrize(("text", "left"), [("lux soap yesterday 3 pm", "lux soap"), ("kal 3 baje gate", "gate"), ("carton C-000123-4", "carton c-000123-4"), ("bill 4521", "bill 4521"), ("24 cartons of tea", "24 cartons of tea"),
                                            ("48 pieces", "48 pieces"), ("R-000012", "r-000012"), ("may day soap", "may day soap"), ("kalashnikov", "kalashnikov")])
def test_only_the_time_is_taken_out(text, left):
    assert find(text, SITE, NOW)[1] == left


def test_no_time_at_all():
    assert find("how much soap is there", SITE, NOW) == (None, "how much soap is there")
