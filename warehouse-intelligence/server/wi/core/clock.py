"""Times: UTC inside, the warehouse's own time zone for days, opening hours and everything shown."""

from __future__ import annotations

import datetime as dt
from collections.abc import Mapping
from typing import Any
from zoneinfo import ZoneInfo


def moment(at: float) -> dt.datetime:
    return dt.datetime.fromtimestamp(at, dt.UTC)


def local(at: dt.datetime, site: Mapping[str, Any]) -> dt.datetime:
    return at.astimezone(ZoneInfo(site["timezone"]))


def today(site: Mapping[str, Any], now: dt.datetime | None = None) -> dt.date:
    return local(now or dt.datetime.now(dt.UTC), site).date()


def day_span(day: dt.date, site: Mapping[str, Any]) -> tuple[dt.datetime, dt.datetime]:
    zone = ZoneInfo(site["timezone"])
    start = dt.datetime.combine(day, dt.time(), zone)
    return start.astimezone(dt.UTC), dt.datetime.combine(day + dt.timedelta(days=1), dt.time(), zone).astimezone(dt.UTC)


def is_open(at: dt.datetime, site: Mapping[str, Any]) -> bool:
    """Is the warehouse at work at this moment? Hours past midnight belong to the day they began."""
    here = local(at, site)
    start, end = site["work_start"], site["work_end"]
    days = set(site["work_days"])
    if start == end:
        return here.isoweekday() in days
    now = here.time()
    if start < end:
        return here.isoweekday() in days and start <= now < end
    if now >= start:
        return here.isoweekday() in days
    return now < end and (here - dt.timedelta(days=1)).isoweekday() in days
