"""Chooses the few things that are worth a person's time.

    important   the answer decides whether somebody is told about goods at the gate: asked at once
    unsure      the model hesitates, and the answer teaches it something it has not seen often
    new_kind    unlike anything answered so far
    audit       picked blindly from what the model decided alone. Without these nobody would know
                how often it is right when it does not ask

A person who is asked too much stops answering, so there is a budget for the day."""

from __future__ import annotations

import datetime as dt
import hashlib
import math
import random
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np

from ..core.clock import share_of_day
from ..db import Row, Tx
from .data import unit, unpack

DAY = dt.timedelta(days=1)


@dataclass(frozen=True)
class Budget:
    daily: int = 15  # ordinary questions
    urgent: int = 40  # important ones come on top, up to this many
    audit: float = 0.12  # share of the ordinary ones that is picked blindly
    pictures: int = 2  # "is every carton marked?" takes longer to answer


def budget_of(site: Row | None) -> Budget:
    chosen = ((site or {}).get("settings") or {}).get("questions_per_day")
    return Budget(daily=int(chosen)) if isinstance(chosen, int | float) and 0 <= chosen <= 100 else Budget()


def importance(m: Row) -> float:
    """What depends on knowing whether this was real?"""
    if m["after_hours"]:
        return 5.0
    if m["match_state"] == "unmatched":
        return {"out": 5.0, "in": 3.0}.get(m["direction"], 2.0)
    return 1.0 if m["match_state"] == "matched" else 0.5


def about_movement(tx: Tx, movement: Any, now: dt.datetime | None = None) -> str | None:
    """Called after a movement was compared with the records. Asks at once if the answer matters now."""
    now = now or dt.datetime.now(dt.UTC)
    m = _with_picture(tx, "m.id = %s", (movement,))
    if not m or m[0]["asked"] or m[0]["verdict"] not in ("pending", "auto_no"):
        return None
    m = m[0]
    weight = importance(m)
    if m["verdict"] == "auto_no":
        # The model says "nothing carried", but it would matter if it were wrong: look at one in four.
        if weight >= 5 and _dice(m["id"]) < 0.25:
            return ask(tx, m, "audit", weight)
        return None
    if weight < 3:
        return None
    site = tx.one("select timezone, settings from wi.site")
    assert site
    urgent = tx.value("select count(*) from wi.question where reason = 'important' and created_at >= %s", (_today(site, now),))
    return ask(tx, m, "important", weight + m["score"]) if urgent < budget_of(site).urgent else None


def ask(tx: Tx, m: Row, reason: str, priority: float) -> str | None:
    row = tx.one(
        """insert into wi.question (kind, subject_id, reason, priority, model_id, model_score) values ('is_movement', %s, %s, %s, %s, %s)
             on conflict (kind, subject_id) where answer is null and withdrawn_at is null do nothing returning id""", (m["id"], reason, priority, m["model_id"], m["score"]))
    if row is None:
        return None
    tx.run("select pg_notify('wi_live', %s)", ('{"kind": "question"}',))
    return str(row["id"])


def plan(tx: Tx, now: dt.datetime | None = None, extra: int = 0, dice: random.Random | None = None) -> list[str]:
    """Spends the part of today's budget that is due by now on the questions that teach the most."""
    now = now or dt.datetime.now(dt.UTC)
    site = tx.one("select * from wi.site")
    if site is None:
        return []
    budget = budget_of(site)
    dice = dice or random.Random()
    asked = tx.one("""select count(*) filter (where reason in ('unsure', 'new_kind', 'audit')) n, count(*) filter (where reason = 'audit') audits
                        from wi.question where kind = 'is_movement' and created_at >= %s""", (_today(site, now),))
    assert asked
    left = extra or max(0, math.ceil(budget.daily * share_of_day(now, site)) - asked["n"])
    out: list[str] = []
    if left <= 0:
        return out
    recent = "m.started_at > %s and not exists (select 1 from wi.question q where q.kind = 'is_movement' and q.subject_id = m.id)"
    alone = _with_picture(tx, f"{recent} and m.verdict in ('auto_yes', 'auto_no')", (now - 3 * DAY,))
    audits = math.ceil(budget.daily * budget.audit * share_of_day(now, site)) - asked["audits"]
    for m in dice.sample(alone, min(max(0, audits), len(alone), left)):
        if key := ask(tx, m, "audit", 1.0):
            out.append(key)
    waiting = _with_picture(tx, f"{recent} and m.verdict = 'pending'", (now - 3 * DAY,))
    for m, reason, value in choose(waiting, _seen_before(tx), left - len(out)):
        if key := ask(tx, m, reason, value):
            out.append(key)
    return out


def choose(waiting: Sequence[Row], known: np.ndarray, many: int) -> list[tuple[Row, str, float]]:
    """The most useful ones, one after the other. After each pick, what looks like it is worth less."""
    if not waiting or many <= 0:
        return []
    x = np.stack([m["look"] for m in waiting])
    p = np.array([m["score"] for m in waiting])
    unsure = 1 - np.abs(2 * p - 1)
    weight = np.array([importance(m) for m in waiting])
    alike = (x @ known.T).max(1) if len(known) else np.zeros(len(x))
    out = []
    free = np.ones(len(x), bool)
    for _ in range(min(many, len(x))):
        fresh = np.clip((0.98 - alike) / 0.25, 0, 1)  # descriptions of two people carrying rarely differ by more
        value = np.where(free, unsure * (0.35 + 0.65 * fresh) + 0.25 * fresh + 0.12 * weight, -np.inf)
        i = int(np.argmax(value))
        out.append((waiting[i], "new_kind" if fresh[i] > 0.8 and unsure[i] < 0.5 else "unsure", float(value[i])))
        free[i] = False
        alike = np.maximum(alike, x @ x[i])
    return out


def similar(tx: Tx, movement: Any, many: int = 6, least: float = 0.93) -> list[Row]:
    """Unanswered movements that look like this one, to be shown together. Each still needs a person's
    tap; the answer to one never answers the others."""
    own = tx.one("select string_agg(features, ''::bytea order by score desc) as views, min(started_at) as at from wi.movement_view where movement_id = %s", (movement,))
    if own is None or not own["views"]:
        return []
    look = unit(unpack(own["views"])[0])
    others = _with_picture(tx, "m.id <> %s and m.verdict in ('pending', 'auto_yes', 'auto_no') and m.started_at > %s - interval '7 days'", (movement, own["at"]))
    found = sorted(({**m, "alike": float(m["look"] @ look)} for m in others), key=lambda m: -m["alike"])
    return [m for m in found[:many] if m["alike"] >= least]


def tidy(tx: Tx, now: dt.datetime | None = None) -> int:
    """Takes back questions that are too old, or whose pictures are gone."""
    now = now or dt.datetime.now(dt.UTC)
    return tx.run(
        """update wi.question q set withdrawn_at = %s where answer is null and withdrawn_at is null and (expires_at < %s
              or kind = 'is_movement' and exists (select 1 from wi.movement m where m.id = q.subject_id and m.verdict in ('yes', 'no', 'unsure'))
              or kind = 'is_movement' and not exists (select 1 from wi.movement_view v join wi.evidence e on e.id in (v.snapshot_id, v.strip_id, v.clip_id)
                   where v.movement_id = q.subject_id and e.state in ('wanted', 'ready')))""", (now, now))


def _with_picture(tx: Tx, where: str, params: Sequence[Any]) -> list[Row]:
    """Movements with something to show. Nobody can answer a question without a picture."""
    rows = tx.all(
        f"""select m.id, m.score, m.verdict::text as verdict, m.direction::text as direction, m.match_state, m.after_hours, m.model_id, m.started_at, v.features, v.camera_id,
                   exists (select 1 from wi.question q where q.kind = 'is_movement' and q.subject_id = m.id) as asked
              from wi.movement m join lateral (select v.features, v.camera_id from wi.movement_view v join wi.evidence e on e.id in (v.snapshot_id, v.clip_id)
                   where v.movement_id = m.id and e.state = 'ready' order by v.score desc limit 1) v on true where {where} order by m.started_at desc limit 1500""", params)
    for r in rows:
        r["look"] = unit(unpack(r.pop("features"))[0])
    return rows


def _seen_before(tx: Tx) -> np.ndarray:
    rows = tx.all("""select v.features from wi.question q join lateral (select features from wi.movement_view where movement_id = q.subject_id order by score desc limit 1) v on true
                      where q.kind = 'is_movement' and (q.answer is not null or q.withdrawn_at is null) order by q.created_at desc limit 1500""")
    return np.stack([unit(unpack(r["features"])[0]) for r in rows]) if rows else np.zeros((0, 1536), np.float32)


def _today(site: Row, now: dt.datetime) -> dt.datetime:
    return now.astimezone(ZoneInfo(site["timezone"])).replace(hour=0, minute=0, second=0, microsecond=0)


def _dice(key: Any) -> float:
    return int.from_bytes(hashlib.sha256(str(key).encode()).digest()[:4], "big") / 2**32


# --- pictures of standing cartons --------------------------------------------------------------------


def about_frame(tx: Tx, frame: Any, now: dt.datetime | None = None) -> str | None:
    """Asks about one small part of a picture. Nobody can check two hundred cartons on a phone, so the
    answer covers only the part that was shown, and only that part is learned from."""
    now = now or dt.datetime.now(dt.UTC)
    site = tx.one("select timezone, settings from wi.site")
    f = tx.one("select * from wi.frame where id = %s", (frame,))
    if site is None or f is None or budget_of(site).daily == 0:
        return None
    if tx.value("select count(*) from wi.question where kind = 'boxes_right' and created_at >= %s", (_today(site, now),)) >= budget_of(site).pictures:
        return None
    look = np.frombuffer(f["features"], np.float16).astype(np.float32)
    look = look / (np.linalg.norm(look) + 1e-9)
    earlier = tx.all("""select f.features, f.region from wi.question q join wi.frame f on f.id = q.subject_id where q.kind = 'boxes_right' and f.camera_id = %s order by q.created_at desc limit 60""", (f["camera_id"],))
    shown = []
    for e in earlier:
        other = np.frombuffer(e["features"], np.float16).astype(np.float32)
        if float(other @ look) / (np.linalg.norm(other) + 1e-9) > 0.99:
            shown.append(e["region"])  # the shelves have not changed since then
    region = _part_to_ask(f["boxes"], shown)
    if region is None:
        return None
    tx.run("update wi.frame set region = %s where id = %s", (_json(region), f["id"]))
    row = tx.one("""insert into wi.question (kind, subject_id, data, reason, priority, model_id) values ('boxes_right', %s, %s, 'unsure', 0.5, %s)
                     on conflict (kind, subject_id) where answer is null and withdrawn_at is null do nothing returning id""", (f["id"], _json({"region": region}), f["model_id"]))
    return str(row["id"]) if row else None


def _json(value: Any) -> Any:
    from psycopg.types.json import Jsonb

    return Jsonb(value)


def _part_to_ask(boxes: Sequence[Sequence[Any]], shown: Sequence[Sequence[float]] = (), width: float = 0.34, height: float = 0.42) -> list[float] | None:
    """The part with a handful of cartons, some of them doubtful, and few cut by its edge. Cartons in
    a part that was `shown` before have been checked already and do not count."""
    best, chosen = 0.0, None
    boxes = [b for b in boxes if not any(s and _shared(b[2:], s) > 0.95 for s in shown)]
    for x0 in np.linspace(0, 1 - width, 7):
        for y0 in np.linspace(0, 1 - height, 6):
            x1, y1 = x0 + width, y0 + height
            if any(_shared((x0, y0, x1, y1), s) > 0.5 for s in shown if s):
                continue
            inside = cut = 0
            doubt = 0.0
            for _, score, bx0, by0, bx1, by1 in boxes:
                share = _shared((bx0, by0, bx1, by1), (x0, y0, x1, y1))
                if share > 0.95:
                    inside += 1
                    doubt += 1 - abs(2 * score - 1)
                elif share > 0.1:
                    cut += 1
            if 1 <= inside <= 12:
                value = doubt + 0.15 * min(inside, 6) - 0.25 * cut
                if value > best:
                    best, chosen = value, [round(float(v), 4) for v in (x0, y0, x1, y1)]
    return chosen


def _shared(a: Sequence[float], b: Sequence[float]) -> float:
    """How much of `a` lies in `b`."""
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    size = (a[2] - a[0]) * (a[3] - a[1])
    return max(0.0, w) * max(0.0, h) / size if size > 0 else 0.0
