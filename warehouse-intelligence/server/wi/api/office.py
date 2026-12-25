"""The owner's desk: people and rights, reports, learning, settings, and the health of this computer."""

from __future__ import annotations

import datetime as dt
import os
import shutil
import zoneinfo
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from ..core import reports
from ..core.clock import day_span, today
from ..core.matching import RULES
from ..core.tell import events
from ..core.wording import LEARNING, fill, word
from ..db import Row
from ..learning import ask
from .base import Answer, C, Call, Problem, changes, found, key_of
from .do import Lang, Text

router = APIRouter()


# --- people ------------------------------------------------------------------------------------------------------


@router.get("/api/people")
def people(c: C, first: dt.date | None = None, last: dt.date | None = None) -> Answer:
    """Hours and what everybody recorded. It counts records; it does not rank people."""
    c.need("people.manage")
    last = last or today(c.site)
    first = first or last
    a, b = day_span(first, c.site)[0], day_span(last, c.site)[1]
    more = {str(p["id"]): p for p in c.db.all("select id, phone, language, active from wi.person")}
    rows = [{**r, **{k: more[str(r["id"])][k] for k in ("phone", "language", "active")}} for r in reports.people(c.db, a, b)]
    shown = {str(r["id"]) for r in rows}
    return Answer({"from": first, "to": last, "people": rows, "left": [p for p in c.db.all("select id, name, role::text as role, phone, language, badge_tag, active from wi.person where not active order by name") if str(p["id"]) not in shown]})


@router.get("/api/person/{key}")
def person(c: C, key: str) -> Answer:
    key = key_of(key)
    if key != c.id:
        c.need("people.manage")
    db = c.db
    p = found(db.one("select id, name, role::text as role, phone, language, badge_tag, active, created_at from wi.person where id = %s", (key,)))
    p["devices"] = db.all("select id, device, created_at, last_seen_at, revoked_at is null and expires_at > now() as open from wi.session where person_id = %s and created_at > now() - interval '120 days' order by last_seen_at desc limit 20", (key,))
    p["shifts"] = db.all("select started_at, ended_at from wi.shift where person_id = %s order by started_at desc limit 60", (key,))
    end = dt.datetime.now(dt.UTC)
    p["month"] = next((r for r in reports.people(db, end - dt.timedelta(days=30), end) if str(r["id"]) == key), None)
    if c.may("evidence.view") or key == c.id:
        p["events"] = events(db, "e.person_id = %s and e.kind <> 'signed_in'", (key,), c.lang, c.zone, 60)
    return Answer(p)


@router.get("/api/rights")
def rights(c: C) -> Answer:
    """Who may do what, as a table the owner can change."""
    c.need("people.manage")
    may: dict[str, list[str]] = {}
    for r in c.db.all("select role::text as role, action from wi.permission order by action"):
        may.setdefault(r["role"], []).append(r["action"])
    return Answer({"actions": c.db.all("select name, changes_total from wi.action order by name"), "may": may})


# --- reports ------------------------------------------------------------------------------------------------------


def _without_money(r: Row) -> Row:
    r["bills"], r["payments"] = [], []
    r["stock"] = {"pieces": r["stock"]["pieces"], "value_paisa": None, "without_price": None}
    return r


@router.get("/api/reports/day/{when}")
def day(c: C, when: dt.date) -> Answer:
    c.need("finance.view", "evidence.view")
    r = reports.day(c.db, when, c.lang, c.site)
    money = c.may("finance.view")
    r["lines"] = reports.day_text(r, c.lang, money)
    return Answer(r if money else _without_money(r))


def _span(c: Call, first: dt.date | None, last: dt.date | None, days: int, most: int = 400) -> tuple[dt.date, dt.date]:
    last = last or today(c.site)
    first = first or last - dt.timedelta(days=days - 1)
    if first > last or (last - first).days > most:
        raise Problem("WI005", "Something is missing or wrong in what was entered.")
    return first, last


@router.get("/api/reports/flow")
def flow(c: C, first: dt.date | None = None, last: dt.date | None = None) -> Answer:
    c.need("finance.view", "evidence.view")
    a, b = _span(c, first, last, 30)
    return Answer(reports.flow_by_day(c.db, a, b, c.site))


@router.get("/api/reports/money")
def money(c: C, first: dt.date | None = None, last: dt.date | None = None) -> Answer:
    c.need("finance.view")
    a, b = _span(c, first or today(c.site).replace(day=1), last, 30)
    return Answer(reports.money(c.db, a, b, c.site))


# --- learning ------------------------------------------------------------------------------------------------------------


@router.get("/api/learning")
def learning(c: C) -> Answer:
    """What the system learned, how it was tested, and how often it is right when it decides alone."""
    c.need("model.manage", "review.answer")
    db, site = c.db, c.site
    out: Row = {"on": (site["settings"] or {}).get("learning") != "off", "questions_per_day": ask.budget_of(site).daily, "tasks": {}}
    for task in ("carry", "detector"):
        models = db.all("""select m.id, m.version, m.status::text as status, m.origin, m.created_at, m.activated_at, m.retired_at, m.metrics, m.settings, d.train, d.exam, d.duplicates from wi.model m left join wi.dataset d on d.id = m.dataset_id
                             where m.task = %s order by m.version desc limit 40""", (task,))
        steps = db.all("""select d.id, d.at, d.decision, d.reason, d.numbers, m.version, o.version as against, p.name as by from wi.model_decision d left join wi.model m on m.id = d.model_id left join wi.model o on o.id = d.against_id
                            left join wi.person p on p.id = d.person_id where d.task = %s order by d.id desc limit 40""", (task,))
        for s in steps:
            s["text"] = fill(LEARNING[s["reason"]], c.lang, {k: v for k, v in (s["numbers"] or {}).items() if isinstance(v, int | float | str)}) if s["reason"] in LEARNING else s["reason"]
        labels = db.one("select count(*)::int as answers, count(*) filter (where value)::int as yes, count(*) filter (where not value)::int as no, count(distinct person_id)::int as people from wi.label_fact where task = %s and replaced_by is null", (task,))
        out["tasks"][task] = {"name": word("detector" if task == "detector" else "carry", c.lang), "models": models, "steps": steps, "labels": labels}
    # Blind checks are picked by chance from what was decided without a person: the honest measure.
    out["checks"] = db.one("""select count(*)::int as n, count(*) filter (where (model_score >= 0.5) = (answer = 'yes'))::int as right, min(answered_at) as since from wi.question
                                where kind = 'is_movement' and reason = 'audit' and answer in ('yes', 'no') and answered_at > now() - interval '90 days'""")
    out["weeks"] = db.all("""select date_trunc('week', answered_at at time zone %s)::date as week, count(*)::int as n, count(*) filter (where (model_score >= 0.5) = (answer = 'yes'))::int as right,
                                    count(*) filter (where reason = 'audit')::int as checks, count(*) filter (where reason = 'audit' and (model_score >= 0.5) = (answer = 'yes'))::int as checks_right
                               from wi.question where kind = 'is_movement' and answer in ('yes', 'no') and model_score is not null and answered_at > now() - interval '26 weeks' group by 1 order by 1""", (site["timezone"],))
    out["month"] = db.one("""select count(*)::int as seen, count(*) filter (where verdict in ('auto_yes', 'auto_no'))::int as alone, count(*) filter (where verdict in ('yes', 'no', 'unsure'))::int as answered, count(*) filter (where verdict = 'pending')::int as open
                               from wi.movement where started_at > now() - interval '30 days'""")
    out["cameras"] = db.all("""select c.name, count(distinct m.id)::int as seen, count(distinct m.id) filter (where m.verdict = 'yes')::int as yes, count(distinct m.id) filter (where m.verdict = 'no')::int as no from wi.movement m
                                 join wi.movement_view v on v.movement_id = m.id join wi.camera c on c.id = v.camera_id where m.started_at > now() - interval '30 days' group by c.id order by seen desc""")
    return Answer(out)


@router.post("/api/questions/more")
def more_questions(c: C) -> Answer:
    """The owner has a minute and wants to teach it more. The worker picks the most useful ones."""
    c.need("review.answer")
    c.db.call("job_add", "more_questions", {}, "more_questions")
    return Answer(None)


# --- settings --------------------------------------------------------------------------------------------------------------


def _zone(name: str) -> str:
    if name not in zoneinfo.available_timezones():
        raise ValueError("unknown time zone")
    return name


Switch = Literal["on", "off"]


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid")
    questions_per_day: Annotated[int, Field(ge=0, le=100)] | None = None
    grace_minutes: Annotated[int, Field(ge=0, le=120)] | None = None  # how long a record may be late before anybody is asked
    learning: Switch | None = None
    summary: Switch | None = None
    whatsapp_pictures: Switch | None = None


class Site(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Text
    timezone: Annotated[str, AfterValidator(_zone)]
    language: Lang
    work_start: dt.time
    work_end: dt.time
    work_days: Annotated[list[Annotated[int, Field(ge=1, le=7)]], Field(max_length=7), AfterValidator(lambda v: sorted(set(v)))]
    options: Options = Options()


def _options(site: Row) -> Row:
    have = site["settings"] or {}
    grace = have.get("grace_minutes")
    return {"questions_per_day": ask.budget_of(site).daily, "grace_minutes": RULES.grace.seconds // 60 if grace is None else grace, "learning": have.get("learning") or "on", "summary": have.get("summary") or "on", "whatsapp_pictures": have.get("whatsapp_pictures") or "on"}


@router.get("/api/site")
def site(c: C) -> Answer:
    c.need("settings.manage")
    s = c.site
    return Answer({**{k: s[k] for k in ("name", "timezone", "language", "work_start", "work_end", "work_days")}, "options": _options(s)})


@router.put("/api/site")
def site_change(c: C, given: Site) -> Answer:
    c.need("settings.manage")
    with c.db.tx() as tx:
        before = found(tx.one("select * from wi.site for update"))
        values = given.model_dump(exclude={"options"})
        for k in ("work_start", "work_end"):
            values[k] = values[k].replace(second=0, microsecond=0, tzinfo=None)
        diff = changes(before, values)
        old, new = _options(before), {k: v for k, v in given.options.model_dump().items() if v is not None}
        if new.get("learning", old["learning"]) != old["learning"]:
            tx.call("require", c.token, "model.manage")
        told = {k: [f"{before[k]:%H:%M}", f"{v:%H:%M}"] if k in ("work_start", "work_end") else pair for k, (_, v) in diff.items() for pair in [diff[k]]} | changes(old, {**old, **new})
        if told:
            tx.update("site", before["id"], {**{k: values[k] for k in diff if k != "work_days"}, "settings": {**(before["settings"] or {}), **new}})
            tx.run("update wi.site set work_days = %s::int[] where id = %s", (values["work_days"], before["id"]))
            tx.call("change_note", c.token, "settings.manage", "settings_changed", None, None, {"fields": told}, {})
    c.__dict__.pop("site", None)  # read it again
    return site(c)


# --- this computer -------------------------------------------------------------------------------------------------------------


def _memory() -> Row:
    try:
        lines = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
        return {"total": int(lines["MemTotal"].split()[0]) * 1024, "free": int(lines["MemAvailable"].split()[0]) * 1024}
    except (OSError, KeyError, ValueError):
        return {"total": None, "free": None}


def _size(folder: Path) -> int:
    total = 0
    for f in folder.rglob("*") if folder.exists() else ():
        try:
            total += f.stat().st_size if f.is_file() else 0
        except OSError:
            continue  # a piece of video that was just thrown away
    return total


@router.get("/api/system")
def system(c: C) -> Answer:
    """Is everything running, is there room, and what did the outside services use this month?"""
    c.need("settings.manage")
    db, s = c.db, c.s
    disk = shutil.disk_usage(s.data)
    month = today(c.site).replace(day=1)
    beat = {r["name"]: r["at"] for r in db.all("select name, at from wi.bookmark where name in ('worker', 'backup')")}
    now = dt.datetime.now(dt.UTC).timestamp()
    seen = db.one("select count(*) filter (where enabled)::int as cameras, max(h.checked_at) as at from wi.camera c left join wi.camera_health h on h.camera_id = c.id") or {}
    return Answer({
        "programs": {
            "worker": {"ok": now - beat.get("worker", 0) < 120, "at": beat.get("worker") and dt.datetime.fromtimestamp(beat["worker"], dt.UTC)},
            "cameras": {"ok": bool(seen.get("at")) and now - seen["at"].timestamp() < 90, "at": seen.get("at"), "needed": bool(seen.get("cameras"))},
        },
        "disk": {"total": disk.total, "free": disk.free, "clips": db.value("select coalesce(sum(bytes), 0)::bigint from wi.evidence where state = 'ready'"), "kept": db.value("select coalesce(sum(bytes), 0)::bigint from wi.evidence where state = 'ready' and keep"),
                 "papers": db.value("select coalesce(sum(bytes), 0)::bigint from wi.document"), "records": db.value("select pg_database_size(current_database())"), "clip_days": s.clip_days},
        "memory": {**_memory(), "video": _size(s.quick("ring")), "minutes": s.ring_minutes, "in_memory": s.memory is not None},
        "computer": {"cores": os.cpu_count(), "load": round(os.getloadavg()[0], 2), "device": s.device, "backend": s.backend},
        "backup": beat.get("backup") and dt.datetime.fromtimestamp(beat["backup"], dt.UTC),
        "whatsapp": {"on": bool(s.wa_phone_id and s.wa_token.get_secret_value()), "used": db.value("select wi.wa_used(%s)", (month,)), "free": s.wa_monthly_free, "failed": db.value("select count(*) from wi.wa_message where outgoing and state = 'failed' and at > now() - interval '7 days'"),
                     "last_in": db.value("select max(at) from wi.wa_message where not outgoing")},
        "cloud": {"on": bool(s.anthropic_api_key.get_secret_value()), "model": s.cloud_model, "used": db.value("select count(*) from wi.cloud_use where at >= %s", (month,)), "limit": s.cloud_monthly_limit},
        "push": bool(s.push_public_key), "phones": db.value("select count(*) from wi.push_subscription"),
        "jobs": {"waiting": db.value("select count(*) from wi.job where state in ('waiting', 'running') and run_at < now() - interval '5 minutes'"),
                 "failed": db.all("select kind, count(*)::int as n, max(finished_at) as at, (array_agg(error order by finished_at desc))[1] as error from wi.job where state = 'failed' and finished_at > now() - interval '7 days' group by kind order by at desc limit 20")},
        "address": s.public_url,
    })


@router.get("/api/system/seal")
def seal(c: C) -> Answer:
    """Goes through the whole book from the first record: was anything changed or left out afterwards?"""
    c.need("settings.manage", "finance.view")
    broken = c.db.call("event_chain_broken_at")
    return Answer({"whole": broken is None, "broken_at": broken, "records": c.db.value("select count(*) from wi.event"), "seal": reports.seal(c.db, dt.datetime.now(dt.UTC))})


# --- notices on this phone ---------------------------------------------------------------------------------------------------------


PUSH_SERVICES = ("fcm.googleapis.com", ".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com")


def _push_service(url: str) -> str:
    """This server later sends to this address, so it must be one of the known services."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not any(("." + (parts.hostname or "")).endswith(end if end[0] == "." else "." + end) for end in PUSH_SERVICES):
        raise ValueError("not a push service")
    return url


Secret = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_=-]{10,200}$")]


class Keys(BaseModel):
    model_config = ConfigDict(extra="ignore")
    p256dh: Secret
    auth: Secret


class Subscription(BaseModel):
    model_config = ConfigDict(extra="ignore")
    endpoint: Annotated[str, StringConstraints(max_length=1000), AfterValidator(_push_service)]
    keys: Keys


@router.post("/api/push")
def push_on(c: C, given: Subscription) -> Answer:
    if not c.s.push_public_key:
        raise Problem("WI004", "Notices are not set up on this computer.")
    # This server can store the keys of a phone but not read them again: only the worker, who rings, can.
    keys = Jsonb(given.keys.model_dump())
    c.db.run("insert into wi.push_subscription (endpoint, person_id, keys) values (%s, %s, %s) on conflict (endpoint) do update set person_id = %s, keys = %s, failed_at = null", (given.endpoint, c.id, keys, c.id, keys))
    return Answer(None)


class Endpoint(BaseModel):
    endpoint: Annotated[str, StringConstraints(max_length=1000)]


@router.post("/api/push/off")
def push_off(c: C, given: Endpoint) -> Answer:
    c.db.run("delete from wi.push_subscription where endpoint = %s and person_id = %s", (given.endpoint, c.id))
    return Answer(None)


@router.post("/api/push/test")
def push_test(c: C) -> Answer:
    if not c.s.push_public_key:
        raise Problem("WI004", "Notices are not set up on this computer.")
    with c.db.tx() as tx:
        key = str(tx.insert("notification", {"person_id": c.id, "kind": "test", "data": {}, "link": "/"}, "id")["id"])
        tx.call("job_add", "push", {"notification": key}, f"push {key}")
    return Answer(None)
