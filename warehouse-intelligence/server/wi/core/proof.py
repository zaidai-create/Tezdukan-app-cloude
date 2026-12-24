"""Finds the video that belongs to a record, and asks for it when it was not cut yet.

    a carton was opened at 15:04 → which camera looks at the opening table? → the clip of that minute

Clips are cut from the last hours kept on this computer, or fetched from the recorder."""

from __future__ import annotations

import datetime as dt
from collections.abc import Iterable, Sequence
from typing import Any

from ..db import Database, Row, Tx

Db = Database | Tx
BEFORE, AFTER = dt.timedelta(seconds=14), dt.timedelta(seconds=6)  # people do the work first and tap afterwards

# Records that are worth a clip at once, and the kinds of places where that work is done.
WORTH: dict[str, tuple[str, ...]] = {
    "carton_opened": ("opening",), "cartons_opened": ("opening",), "pieces_taken": ("opening",), "stock_damaged": ("opening", "receiving"),
    "carton_loaded": ("dispatch", "gate"), "carton_unloaded": ("dispatch", "gate"), "goods_loaded": ("dispatch", "gate"), "customer_return": ("gate", "receiving"), "supplier_return": ("gate", "dispatch"),
    "delivery_line_counted": ("receiving", "gate"),
}


def cameras_for(db: Db, zones: Sequence[Any] = (), kinds: Sequence[str] = ()) -> list[Row]:
    """Cameras that see these places, best view first: a place that fills more of the picture is seen better."""
    rows = db.all(
        """select c.id, c.name, z.id as zone_id, z.kind::text as kind, v.shape, coalesce(h.status = 'ok', false) as watching from wi.camera_zone v join wi.camera c on c.id = v.camera_id and c.enabled
             join wi.zone z on z.id = v.zone_id and z.active left join wi.camera_health h on h.camera_id = c.id where z.id = any(%s::uuid[]) or z.kind::text = any(%s)""", ([str(z) for z in zones], list(kinds)))
    exact = {str(z) for z in zones}
    best: dict[Any, tuple[tuple[Any, ...], Row]] = {}
    for r in rows:
        rank = (str(r["zone_id"]) in exact, -(kinds.index(r["kind"]) if r["kind"] in kinds else 99), r["watching"], _size(r["shape"]))
        if r["id"] not in best or rank > best[r["id"]][0]:
            best[r["id"]] = (rank, r)
    return [r for _, r in sorted(best.values(), key=lambda x: x[0], reverse=True)]


def _size(shape: Sequence[Sequence[float]]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(shape, [*shape[1:], shape[0]], strict=True))) / 2 if len(shape) > 2 else 0.0


def want_clip(tx: Tx, camera: Any, a: dt.datetime, b: dt.datetime, links: Iterable[tuple[str, Any]] = (), keep: bool = False, kind: str = "clip") -> str:
    """The clip of a camera from a to b. Uses one that already covers the time instead of cutting it twice."""
    slack = dt.timedelta(seconds=2)
    known = tx.one("""select id from wi.evidence where camera_id = %s and kind = %s and state in ('wanted', 'ready') and from_at <= %s and to_at >= %s order by to_at - from_at limit 1""", (camera, kind, a + slack, b - slack))
    key = known["id"] if known else tx.insert("evidence", {"kind": kind, "camera_id": camera, "from_at": a, "to_at": b, "keep": keep}, "id")["id"]
    if known and keep:
        tx.run("update wi.evidence set keep = true where id = %s", (key,))
    for type_, thing in links:
        tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, %s, %s) on conflict do nothing", (key, type_, thing))
    return str(key)


def clip_for_event(tx: Tx, e: Row) -> str | None:
    """Called for every new record. Cuts the clip while the recording is still on this computer."""
    kinds = WORTH.get(e["kind"])
    if kinds is None or e["person_id"] is None:
        return None
    place = tx.value("select zone_id from wi.carton where id = %s", (e["subject_id"],)) if e["subject_type"] == "carton" else None
    found = [c for c in cameras_for(tx, (), kinds) if c["watching"]]
    if not found and place:
        found = [c for c in cameras_for(tx, [place]) if c["watching"]]
    if not found:
        return None
    links = [(e["subject_type"], e["subject_id"])] if e["subject_id"] else []
    links += [(r["type"], r["id"]) for r in tx.all("select type, id from wi.event_link where event_id = %s and type in ('carton', 'dispatch', 'receiving')", (e["id"],))]
    return want_clip(tx, found[0]["id"], e["at"] - BEFORE, e["at"] + AFTER, dict.fromkeys(links))


def of(db: Db, type_: str, key: Any) -> list[Row]:
    """All pictures and clips linked to a thing, newest first."""
    return db.all(
        """select e.id, e.kind::text as kind, e.state::text as state, e.from_at, e.to_at, e.source, e.keep, e.detail, c.name as camera, e.camera_id from wi.evidence_link l join wi.evidence e on e.id = l.evidence_id
             left join wi.camera c on c.id = e.camera_id where l.type = %s and l.id = %s order by e.from_at desc nulls last, e.kind limit 400""", (type_, key))


def views(db: Db, movements: Sequence[Any]) -> dict[str, list[Row]]:
    """What each camera saw of these movements, best view first, with the path of the person in the picture."""
    out: dict[str, list[Row]] = {}
    for r in db.all(
        """select v.movement_id::text as movement, v.camera_id, c.name as camera, v.score, v.track, v.started_at, v.ended_at, v.snapshot_id, v.strip_id, v.clip_id,
                  s.state::text as snapshot, f.state::text as strip, k.state::text as clip, s.from_at as snapshot_at, k.from_at as clip_from
             from wi.movement_view v join wi.camera c on c.id = v.camera_id left join wi.evidence s on s.id = v.snapshot_id left join wi.evidence f on f.id = v.strip_id left join wi.evidence k on k.id = v.clip_id
            where v.movement_id = any(%s::uuid[]) order by v.score desc""", ([str(m) for m in movements],)):
        out.setdefault(r.pop("movement"), []).append(r)
    return out


def attach(rows: Sequence[Row], proof: Sequence[Row], slack: dt.timedelta = dt.timedelta(seconds=3)) -> None:
    """Gives each row (it needs an `at`) the clips and pictures that show that very moment."""
    for r in rows:
        r["proof"] = [p for p in proof if p["from_at"] and p["to_at"] and p["from_at"] - slack <= r["at"] <= p["to_at"] + slack and p["state"] in ("wanted", "ready")]
