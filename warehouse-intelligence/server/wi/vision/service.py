"""The camera process: keeps every camera watched, writes what was seen, and cuts the evidence.

It uses the database role wi_worker, which may record what it saw and may not touch stock."""

from __future__ import annotations

import contextlib
import hashlib
import heapq
import json
import logging
import queue
import shutil
import threading
import time
import uuid
from collections import deque
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from ..config import Settings
from ..core.clock import is_open, moment
from ..db import Database, Tx
from ..learning.models import Shelf
from .album import OLD_S, Album, Arriving, Player, read
from .evidence import BADGE, CARTON, PAD_S, Label, Recorder, clip, jpeg, look_closer
from .fuse import Fuser, Happening
from .geometry import Floor
from .health import Health, HealthCheck, small
from .now import Plan, Scene, pack, places, wanted, write
from .stream import Live, Recording, Ring, make_room, size_of
from .tags import TagReader
from .watch import Camera, Models, Presence, Sight, Watcher
from .zones import View

log = logging.getLogger("wi.vision")
WIDTH = 704  # working width; the detector sees 384, and people are cut out at this size


def load_cameras(db: Database) -> dict[str, tuple[Camera, dict[str, Any]]]:
    gates = frozenset(str(r["id"]) for r in db.all("select id from wi.zone where kind = 'gate' and active"))
    rows = db.all(
        """select c.*, coalesce((select jsonb_agg(jsonb_build_array(z.zone_id, z.shape)) from wi.camera_zone z
             join wi.zone p on p.id = z.zone_id and p.active where z.camera_id = c.id), '[]') zones
             from wi.camera c where c.enabled order by c.name"""
    )
    out = {}
    for r in rows:
        floor = None
        if r["floor_points"]:
            with contextlib.suppress(ValueError):
                floor = Floor(r["floor_points"])
        view = View([(str(z), shape) for z, shape in r["zones"]], r["gate_line"])
        out[str(r["id"])] = (Camera(str(r["id"]), r["name"], r["main_url"], r["sub_url"], r["channel"], r["is_gate"], r["read_tags"], view, floor, gates), r)
    return out


class Running:
    """Everything that belongs to one camera while it is watched."""

    def __init__(self, camera: Camera, row: dict[str, Any], s: Settings, models: Callable[[], Models]):
        self.camera, self.row, self.s, self.models = camera, row, s, models
        folder = s.quick("ring") / camera.id
        self.ring: Recording | None = Album(folder, s) if row["kind"] in ("device", "file") else Ring(folder, camera.main_url, s) if s.ring_minutes > 0 else None
        self.player = Player(s.data / camera.main_url, self.ring, s) if row["kind"] == "file" and isinstance(self.ring, Album) else None
        self.recorder = Recorder(camera.main_url, s) if camera.main_url.startswith("rtsp") else None
        self.live: Live | None = None
        self.watcher: Watcher | None = None
        self.size = (WIDTH, 396)
        self.main_size: tuple[int, int] | None = None
        self.busy = threading.Lock()
        self.latest: np.ndarray | None = None
        self.now: tuple[Scene, np.ndarray] | None = None  # the last picture together with what was found in it
        self.shown = self.shown_at = 0.0
        self.looked: deque[float] = deque(maxlen=60)
        self.last_step = 0.0
        self.last_scan = time.time()
        self.health = Health("offline")
        self.health_since = time.time()
        self.check: HealthCheck | None = None
        self._stop = threading.Event()
        threading.Thread(target=self._start, daemon=True, name=f"start {camera.name}").start()

    def _start(self) -> None:
        if self.player:
            self.player.start()
        sizes = self._sizes()
        if sizes is None:
            return
        (sub_width, sub_height), self.main_size = sizes
        # Many small streams are squeezed (704x576 for a wide picture). The main stream has the true shape.
        shape = self.main_size[1] / self.main_size[0]
        # A picture that stands on its side (a phone held upright) is not looked at in more detail than a wide one.
        width = min(WIDTH, sub_width) if shape <= 1 else min(WIDTH, sub_height) / shape
        self.size = (int(width) // 2 * 2, round(width * shape / 2) * 2)
        self.watcher = Watcher(self.camera, self.models())
        self.check = HealthCheck(self._reference(), self.s.watch_fps)
        self.live = Arriving(self.ring, self.s, *self.size) if isinstance(self.ring, Album) else Live(self.camera.sub_url, self.s, self.s.watch_fps, *self.size)
        if self._stop.is_set():
            return
        self.live.start()
        if self.ring:
            self.ring.start()

    def _sizes(self) -> tuple[tuple[int, int], tuple[int, int]] | None:
        """Asks the camera how large its pictures are. Keeps trying while it is off."""
        wait = 3.0
        while not self._stop.is_set():
            if isinstance(self.ring, Album):
                new = self.ring.newest()
                picture = read(new[1]) if new and time.time() - new[0] < OLD_S else None
                if picture is not None:
                    size = picture.shape[1], picture.shape[0]
                    return size, size
                self._stop.wait(0.2)
                continue
            sub, main = size_of(self.camera.sub_url, self.s), size_of(self.camera.main_url, self.s)
            if sub and main:
                return sub[:2], main[:2]
            self._stop.wait(wait)
            wait = min(wait * 1.5, 60)
        return None

    @property
    def turned(self) -> bool:
        return isinstance(self.live, Arriving) and self.live.turned

    def change(self, camera: Camera, row: dict[str, Any]) -> None:
        """Somebody drew the door anew or named the camera differently: no need to connect again."""
        if row["view_set_at"] != self.row["view_set_at"] and self.check:
            self.check.reference = None  # taken again as soon as nobody is in view
        self.camera, self.row = camera, row
        if self.watcher:
            self.watcher.camera = camera

    def _reference_file(self) -> Path:
        return self.s.folder("reference") / f"{self.camera.id}.npy"

    def _reference(self) -> np.ndarray | None:
        file = self._reference_file()
        if file.exists() and file.stat().st_mtime > self.row["view_set_at"].timestamp():
            return np.load(file)
        return None

    def keep_reference(self, picture: np.ndarray) -> None:
        assert self.check
        self.check.reference = small(picture)
        np.save(self._reference_file(), self.check.reference)

    def stop(self) -> None:
        self._stop.set()
        for part in (self.player, self.live, self.ring):
            if part:
                part.stop()

    def still(self) -> np.ndarray | None:
        """The newest full-quality picture, from the ring."""
        if not self.ring or not self.main_size:
            return None
        now = time.time()
        newest: deque[tuple[float, np.ndarray]] = deque(self.ring.stills(now - 4, now, 1, *self.main_size), maxlen=1)
        return newest[0][1] if newest else None


class Vision:
    def __init__(self, db: Database, s: Settings, clock: Callable[[], float] = time.time):
        self.db, self.s, self.clock = db, s, clock
        self.shelf = Shelf(db, s)
        self.models = self.shelf.load(streams=s.detectors)
        self.running: dict[str, Running] = {}
        self.fuser = Fuser({})
        self.seen: queue.Queue[Sight | Presence] = queue.Queue()
        self.todo: queue.Queue[str] = queue.Queue()
        self.stopping = threading.Event()
        self.site: dict[str, Any] = {}
        self.sure: dict[str, float | None] = {"yes": None, "no": None}
        self.plan = Plan()
        self._plan_at, self._plan_text = 0.0, ""
        self._clips: list[tuple[float, str, str, float, float]] = []  # when it can be cut, evidence, camera, from, to
        self.quiet_s = 15.0  # standing goods are counted when nobody has been in view for this long
        self._writer = threading.Lock()
        self._threads: list[threading.Thread] = []

    # --- life ------------------------------------------------------------------------------------

    def start(self) -> None:
        self.reload()
        for n in range(self.s.detectors):
            self._run(self._keep(self._think), f"think {n}")
        self._run(self._keep(self._prove), "evidence")
        for name, seconds, work in (
            ("collect", 0.25, self.collect), ("health", 5.0, self.look_after), ("reload", 3.0, self.reload),
            ("live", 0.2, self.publish), ("rings", 10.0, self.clean_rings), ("clean", 300.0, self.clean), ("clock", 3600.0, self.check_clocks),
        ):
            self._run(self._every(seconds, work), name)
        for row in self.db.all(
            """select distinct v.movement_id from wi.movement_view v join wi.evidence e on e.id in (v.snapshot_id, v.strip_id, v.clip_id) where e.state = 'wanted'"""
        ):
            self.todo.put(str(row["movement_id"]))  # left over from before a restart

    def stop(self) -> None:
        self.stopping.set()
        for run in self.running.values():
            run.stop()
        end = time.monotonic() + 5
        for t in self._threads:
            t.join(max(0.0, end - time.monotonic()))

    def _run(self, work: Callable[[], None], name: str) -> None:
        t = threading.Thread(target=work, daemon=True, name=name)
        t.start()
        self._threads.append(t)

    def _keep(self, work: Callable[[], bool]) -> Callable[[], None]:
        def loop() -> None:
            while not self.stopping.is_set():
                try:
                    if not work():
                        self.stopping.wait(0.02)
                except Exception:
                    log.exception("%s failed; going on", threading.current_thread().name)
                    self.stopping.wait(1)
        return loop

    def _every(self, seconds: float, work: Callable[[], None]) -> Callable[[], None]:
        def loop() -> None:
            while not self.stopping.wait(seconds):
                try:
                    work()
                except Exception:
                    log.exception("%s failed; trying again", threading.current_thread().name)
        return loop

    def reload(self) -> None:
        """Takes over changed cameras, places, opening hours and models without a restart."""
        self.site = self.db.one("select * from wi.site") or {}
        if self.shelf.refresh(self.models):
            log.info("a new model is in use")
        self.sure = self.shelf.sure
        fresh = load_cameras(self.db)
        for key, run in list(self.running.items()):
            if key not in fresh or _source(fresh[key][1]) != _source(run.row):
                run.stop()
                del self.running[key]
        for key, (camera, row) in fresh.items():
            if key not in self.running:
                self.running[key] = Running(camera, row, self.s, lambda: self.models)
            elif row != self.running[key].row:
                self.running[key].change(camera, row)
        self.fuser.cameras = {k: r.camera for k, r in self.running.items()}
        if fresh.keys() != {str(r["camera_id"]) for r in self.db.all("select camera_id from wi.camera_health")}:
            self._close_old(fresh)

    def _close_old(self, fresh: dict[str, Any]) -> None:
        with self.db.tx() as tx:
            for key in fresh:
                tx.run("insert into wi.camera_health (camera_id) values (%s) on conflict do nothing", (key,))
            tx.run("update wi.camera_gap set to_at = now() where to_at is null and not camera_id = any(%s)", ([uuid.UUID(k) for k in fresh],))

    # --- seeing ----------------------------------------------------------------------------------

    def _think(self) -> bool:
        """Take the picture that has waited longest for attention. Cameras with people come first."""
        ready = [r for r in self.running.values() if r.live and r.watcher and r.live._picture]
        ready.sort(key=lambda r: r.last_step + (0 if r.watcher and r.watcher.tracker.tracks else 0.15))
        for run in ready:
            if not run.busy.acquire(blocking=False):
                continue
            try:
                assert run.live and run.watcher
                got = run.live.take()
                if got is None:
                    continue
                at, picture = got
                run.last_step, run.latest = time.time(), picture
                before = len(run.watcher.tracker.tracks)
                for thing in run.watcher.step(picture, at):
                    self.seen.put(thing)
                run.now = run.watcher.scene, picture
                if before:
                    run.looked.append(at)
                if wanted(self.s.quick("live"), run.camera.id):
                    self._show(run)  # somebody is looking: at once
                return True
            finally:
                run.busy.release()
        return self._scan()

    def collect(self) -> None:
        now = self.clock()
        while True:
            try:
                thing = self.seen.get_nowait()
            except queue.Empty:
                break
            if isinstance(thing, Sight):
                self.fuser.add(thing)
            else:
                self.save_presence(thing)
        carrying = {key: t for key, r in list(self.running.items()) if r.watcher and (t := r.watcher.carries.since()) is not None}
        for happening in self.fuser.ready(now, carrying):
            self.todo.put(self.save(happening))
        for key, run in list(self.running.items()):
            if run.turned:  # the phone was turned: its pictures have another shape now
                run.stop()
                self.running[key] = Running(run.camera, run.row, self.s, lambda: self.models)

    # --- writing down ------------------------------------------------------------------------------

    def save_presence(self, p: Presence) -> None:
        late = not is_open(moment(p.start), self.site)
        self.db.insert("presence", {"camera_id": p.camera, "zone_id": p.zone, "from_at": moment(p.start), "to_at": moment(p.end), "people": p.people, "after_hours": late}, "id")
        self.db.call("job_add", "match_presence", {}, "match_presence", moment(self.clock() + 20))

    def verdict(self, score: float) -> str:
        yes, no = self.sure.get("yes"), self.sure.get("no")
        return "auto_yes" if yes is not None and score >= yes else "auto_no" if no is not None and score <= no else "pending"

    def save(self, h: Happening) -> str:
        """Writes the movement at once; the evidence follows from the ring a moment later."""
        info = h.summary()
        with self._writer, self.db.tx() as tx:
            if h.movement is None:
                row = tx.insert("movement", {
                    "started_at": moment(h.start), "ended_at": moment(h.end), "direction": info["direction"], "from_zone_id": info["from_zone"], "to_zone_id": info["to_zone"],
                    "score": h.score, "model_id": self.models.head_id, "verdict": self.verdict(h.score), "after_hours": not is_open(moment(h.start), self.site),
                }, "id")
                h.movement = str(row["id"])
                tx.call("event_from_machine", "camera", "movement_seen", "movement", h.movement,
                        {"direction": info["direction"], "score": round(h.score, 3), "from": info["from_zone"], "to": info["to_zone"]},
                        {"camera": sorted({s.camera for s in h.sights}), "zone": sorted({z for z in (info["from_zone"], info["to_zone"]) if z})})  # type: ignore[type-var]
            else:
                tx.run("""update wi.movement set started_at = least(started_at, %s), ended_at = greatest(ended_at, %s), direction = %s, from_zone_id = %s, to_zone_id = %s, score = greatest(score, %s)
                           where id = %s and verdict not in ('yes', 'no', 'unsure')""",
                       (moment(h.start), moment(h.end), info["direction"], info["from_zone"], info["to_zone"], h.score, h.movement))
            for s in h.sights[h.saved:]:
                proof = {
                    "snapshot_id": self._want(tx, "snapshot", s.camera, s.best_at, s.best_at),
                    "strip_id": self._want(tx, "filmstrip", s.camera, s.start, s.end),
                    "clip_id": self._want(tx, "clip", s.camera, s.start - PAD_S, s.end + PAD_S),
                }
                tx.insert("movement_view", {
                    "movement_id": h.movement, "camera_id": s.camera, "started_at": moment(s.start), "ended_at": moment(s.end), "score": s.score,
                    "track": [[round(q[0] - s.start, 2), *(round(v, 4) for v in q[1:])] for q in s.track], "features": s.features.astype(np.float16).tobytes(), **proof,
                }, "id")
                for e in proof.values():
                    tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, 'movement', %s)", (e, h.movement))
            h.saved = len(h.sights)
        return h.movement

    @staticmethod
    def _want(tx: Tx, kind: str, camera: str, start: float, end: float) -> str:
        return str(tx.insert("evidence", {"kind": kind, "camera_id": camera, "from_at": moment(start), "to_at": moment(end)}, "id")["id"])

    # --- evidence ----------------------------------------------------------------------------------

    def _prove(self) -> bool:
        if not hasattr(self, "_reader"):
            self._reader = TagReader()
        with contextlib.suppress(queue.Empty):
            self.prove(self.todo.get(timeout=0.3))
            return True
        if self._clips and self._clips[0][0] <= time.time():
            _, evidence, camera, start, end = heapq.heappop(self._clips)
            self._clip(evidence, self.running.get(camera), start, end)
            self._told("evidence_ready", evidence=evidence)
            return True
        return self.fetch_wanted()

    def _told(self, kind: str, **more: str) -> None:
        self.db.run("select pg_notify('wi_live', %s)", (json.dumps({"kind": kind, **more}),))

    def prove(self, movement: str) -> None:
        views = self.db.all("select * from wi.movement_view where movement_id = %s order by started_at", (movement,))
        carried: list[Label] = []
        badges: list[Label] = []
        for v in views:
            state = {str(e["id"]): e["state"] for e in self.db.all("select id, state::text as state from wi.evidence where id in (%s, %s)", (v["snapshot_id"], v["clip_id"]))}
            run = self.running.get(str(v["camera_id"]))
            start, end = v["started_at"].timestamp(), v["ended_at"].timestamp()
            clip_id = str(v["clip_id"])
            if state.get(clip_id) == "wanted" and not any(c[1] == clip_id for c in self._clips):
                # The clip goes on a little after the carry. What comes then has not happened yet.
                heapq.heappush(self._clips, (end + PAD_S + 1.0, clip_id, str(v["camera_id"]), start - PAD_S, end + PAD_S))
            if state.get(str(v["snapshot_id"])) != "wanted":
                continue
            track = [[q[0] + start, *q[1:]] for q in v["track"]]
            best = self.db.value("select from_at from wi.evidence where id = %s", (v["snapshot_id"],)).timestamp()
            frames: Iterator[tuple[float, np.ndarray]] = iter(())
            if run and run.ring and run.main_size:
                fps = float(np.clip(24 / max(end - start, 1), 1.5, 5))
                frames = run.ring.stills(start - 0.3, end + 0.3, fps, *run.main_size)
            close = look_closer(frames, track, best, self._reader)
            self._ready(v["snapshot_id"], close.snapshot, "image/jpeg", "jpg")
            self._ready(v["strip_id"], close.strip, "image/jpeg", "jpg")
            if run:
                self._labels(run.camera, movement, close.labels)
            carried += [x for x in close.labels if x.family == CARTON and x.carried]
            badges += [x for x in close.labels if x.family == BADGE and x.carried]
        carton = self._carton(carried)
        person = self._person(badges)
        with self.db.tx() as tx:
            if carton:
                tx.run("update wi.movement set carton_id = %s where id = %s and carton_id is null", (carton, movement))
            if person:
                tx.run("update wi.movement set person_id = %s, person_from = 'badge' where id = %s and person_id is null", (person, movement))
            tx.call("job_add", "match_movement", {"movement": movement}, f"match_movement {movement}")
        self._told("movement_ready", movement=movement)

    def _carton(self, labels: list[Label]) -> str | None:
        """The one carton whose label moved along. Two different ones: nothing is claimed."""
        numbers = {x.number for x in labels}
        if len(numbers) != 1:
            return None
        return self.db.value("select id from wi.carton where tag = %s and state in ('arriving', 'sealed', 'open', 'empty')", (numbers.pop(),))

    def _person(self, labels: list[Label]) -> str | None:
        numbers = {x.number for x in labels}
        return self.db.value("select id from wi.person where badge_tag = %s and active", (numbers.pop(),)) if len(numbers) == 1 else None

    def _labels(self, camera: Camera, movement: str | None, labels: list[Label]) -> None:
        for x in labels:
            at = moment(x.times[-1])
            zone = camera.view.zone_at(x.places[-1])
            carton = person = None
            if x.family == CARTON:
                carton = self.db.value(
                    """select id from wi.carton where tag = %s order by (state in ('arriving', 'sealed', 'open', 'empty')) desc, updated_at desc limit 1""", (x.number,))
            else:
                person = self.db.value("select id from wi.person where badge_tag = %s", (x.number,))
            self.db.insert("tag_sighting", {"camera_id": camera.id, "at": at, "family": x.family, "tag": x.number, "zone_id": zone, "carton_id": carton, "person_id": person, "movement_id": movement, "margin": x.margin}, "id")
            if carton:
                self.db.call("carton_seen", carton, camera.id, zone, at)
                self.db.call("job_add", "match_label", {"carton": str(carton), "camera": camera.id, "at": at.isoformat()}, f"match_label {carton}")

    def _path(self, evidence: Any, ending: str) -> Path:
        day = moment(self.clock())
        return self.s.folder("evidence") / f"{day:%Y/%m/%d}" / f"{evidence}.{ending}"

    def _ready(self, evidence: Any, data: bytes | None, mime: str, ending: str, source: str = "live") -> None:
        if data is None:
            self.db.run("update wi.evidence set state = 'missing', detail = 'no recording of this moment' where id = %s", (evidence,))
            return
        path = self._path(evidence, ending)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        self._filed(evidence, path, mime, source)

    def _filed(self, evidence: Any, path: Path, mime: str, source: str) -> None:
        with path.open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").digest()
        self.db.run("update wi.evidence set state = 'ready', path = %s, mime = %s, bytes = %s, sha256 = %s, source = %s where id = %s",
                    (str(path.relative_to(self.s.data)), mime, path.stat().st_size, digest, source, evidence))

    def _clip(self, evidence: Any, run: Running | None, start: float, end: float) -> None:
        path = self._path(evidence, "mp4")
        source = clip(run.ring, run.recorder, start, end, path) if run else None
        if source:
            self._filed(evidence, path, "video/mp4", source)
        else:
            self.db.run("update wi.evidence set state = 'missing', detail = 'no recording of this moment' where id = %s", (evidence,))

    def fetch_wanted(self) -> bool:
        """A person asked for the video of a certain moment."""
        row = self.db.one("""select e.* from wi.evidence e where state = 'wanted' and kind in ('clip', 'snapshot') and to_at < now() - interval '4 seconds'
                              and not exists (select 1 from wi.movement_view v where e.id in (v.clip_id, v.snapshot_id)) order by created_at limit 1""")
        if row is None:
            return False
        run = self.running.get(str(row["camera_id"]))
        start, end = row["from_at"].timestamp(), row["to_at"].timestamp()
        if row["kind"] == "clip":
            self._clip(row["id"], run, start, min(end, start + 600))
        else:
            picture = None
            if run and run.ring and run.main_size:
                picture = next((p for _, p in run.ring.stills(start, start + 1, 2, *run.main_size)), None)
            self._ready(row["id"], None if picture is None else jpeg(picture, 88, 1920), "image/jpeg", "jpg")
        self._told("evidence_ready", evidence=str(row["id"]))
        return True

    # --- counting what stands around ------------------------------------------------------------------

    def _scan(self) -> bool:
        """When nothing moves: count the cartons each camera can see, piece by piece in full quality."""
        now = time.time()
        for run in self.running.values():
            due = now - run.last_scan > self.s.scan_minutes * 60 and run.watcher and now - run.watcher.last_person_at > self.quiet_s
            if due and run.health.status == "ok" and run.busy.acquire(blocking=False):
                try:
                    run.last_scan = now
                    picture = run.still()
                    if picture is not None:
                        self.scan(run.camera, picture, now)
                finally:
                    run.busy.release()
                return True
        return False

    def scan(self, camera: Camera, picture: np.ndarray, at: float) -> None:
        h, w = picture.shape[:2]
        found = [d for d in self.models.detector.in_tiles(picture) if d.kind == "carton"]
        counts: dict[str, int] = {zone: 0 for zone, _ in camera.view.zones}
        for d in found:
            zone = camera.view.zone_at(((d.box[0] + d.box[2]) / 2 / w, d.box[3] / h))
            if zone:
                counts[zone] += 1
        reader = getattr(self, "_scan_reader", None) or TagReader()
        self._scan_reader = reader
        labels = [Label(t.family, t.number, [at], [(t.x / w, t.y / h)], t.margin) for t in reader(picture) if t.margin > 40]
        self._labels(camera, None, [x for x in labels if x.family == CARTON])
        features = self.models.embedder([picture])[0]
        name = f"{uuid.uuid4()}.jpg"
        (self.s.folder("frames") / name).write_bytes(jpeg(picture, 90, 1920))
        with self.db.tx() as tx:
            for zone, n in counts.items():
                tx.insert("visible_count", {"camera_id": camera.id, "zone_id": zone, "at": moment(at), "cartons": n}, "camera_id")
            row = tx.insert("frame", {
                "camera_id": camera.id, "at": moment(at), "path": f"frames/{name}", "width": w, "height": h, "model_id": self.models.detector_id,
                "boxes": [["carton", round(d.score, 3), *(round(v, 5) for v in (d.box[0] / w, d.box[1] / h, d.box[2] / w, d.box[3] / h))] for d in found],
                "features": features.astype(np.float16).tobytes(),
            }, "id")
            tx.call("job_add", "ask_frame", {"frame": str(row["id"])})

    # --- looking after the cameras ----------------------------------------------------------------------

    def look_after(self) -> None:
        now = time.time()
        for key, run in list(self.running.items()):
            fps = run.live.measured_fps if run.live else 0.0
            fresh = run.live is not None and now - run.live.last_at < 6
            health = run.check(run.latest if fresh else None, fps) if run.check else Health("offline", detail="no answer from the camera")
            if run.check and run.check.reference is None and health.status == "ok" and run.watcher and now - run.watcher.last_person_at > 5 and run.latest is not None:
                run.keep_reference(run.latest)
            changed = health.status != run.health.status
            if changed:
                run.health_since = now
            run.health = health
            recent = [t for t in run.looked if now - t < 10]
            looked = (len(recent) - 1) / max(recent[-1] - recent[0], 0.2) if len(recent) > 2 else None
            with self.db.tx() as tx:
                old = tx.one("select status, checked_at from wi.camera_health where camera_id = %s for update", (key,))
                tx.run("""update wi.camera_health set status = %s, since = case when status = %s then since else now() end, checked_at = now(), fps = %s, looked_fps = coalesce(%s, looked_fps),
                          sharpness = %s, brightness = %s, shift = %s, detail = %s where camera_id = %s""",
                       (health.status, health.status, health.fps, looked, health.sharpness, health.brightness, health.shift, health.detail, key))
                if old:
                    self._gaps(tx, key, old, health.status)

    def _gaps(self, tx: Tx, camera: str, old: dict[str, Any], status: str) -> None:
        """A gap is written down as soon as a camera stops watching, also when this program was off."""
        open_gap = tx.one("select id, status, from_at < now() - interval '3 minutes' as long from wi.camera_gap where camera_id = %s and to_at is null", (camera,))
        if open_gap is None and old["status"] == "ok":
            asleep = tx.value("select %s < now() - interval '90 seconds'", (old["checked_at"],))
            if asleep:
                tx.run("insert into wi.camera_gap (camera_id, status, from_at, to_at) values (%s, 'offline', %s, now())", (camera, old["checked_at"]))
        if status == "ok":
            if open_gap:
                tx.run("update wi.camera_gap set to_at = now() where id = %s", (open_gap["id"],))
                tx.call("event_from_machine", "system", "camera_back", "camera", camera, {"was": open_gap["status"]})
                tx.call("case_settled", "camera_problem", "camera", camera, "camera_works_again")
        elif open_gap is None:
            tx.run("insert into wi.camera_gap (camera_id, status, from_at) values (%s, %s, now())", (camera, status))
            tx.call("event_from_machine", "system", "camera_stopped", "camera", camera, {"status": status})
        else:
            if open_gap["status"] != status:
                tx.run("update wi.camera_gap set status = %s where id = %s", (status, open_gap["id"]))
            if open_gap["long"]:
                gate = tx.value("select is_gate from wi.camera where id = %s", (camera,))
                tx.call("case_open", "camera_problem", "camera", camera, {"status": status}, 6.0 if gate else 3.0)

    def check_clocks(self) -> None:
        for key, run in list(self.running.items()):
            if run.recorder and run.recorder.box:
                with contextlib.suppress(Exception):
                    self.db.run("update wi.camera_health set clock_off_s = %s where camera_id = %s", (run.recorder.clock_error(), key))

    def publish(self) -> None:
        """For the owner's screen: pictures with their boxes, and who stands where on the floor plan. A
        camera somebody is looking at shows every picture at once, the others one every two seconds."""
        folder, now = self.s.quick("live"), time.time()
        for run in list(self.running.values()):
            if now - run.shown_at >= 2.0 and run.busy.acquire(blocking=False):
                try:
                    self._show(run)
                finally:
                    run.busy.release()
        if now - self._plan_at < 0.35:
            return
        scenes = {key: run.now[0] for key, run in list(self.running.items()) if run.now}
        dots = self.plan.update(scenes, now)
        view = {"people": [{"id": d.id, "x": round(d.x, 2), "y": round(d.y, 2), "carry": (d.carry or 0) >= 0.5, "zone": d.zone} for d in dots], "places": places(scenes, now)}
        text = json.dumps(view)
        if text != self._plan_text or now - self._plan_at > 5:
            write(folder / "floor.json", json.dumps({"at": round(now, 2), **view}).encode())
            self._plan_at, self._plan_text = now, text

    def _show(self, run: Running) -> None:
        if run.now is None or run.now[0].at <= run.shown:
            return
        scene, picture = run.now
        run.shown, run.shown_at = scene.at, time.time()
        write(self.s.quick("live") / f"{run.camera.id}.now", pack({**scene.view(), "size": [picture.shape[1], picture.shape[0]]}, cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 74])[1].tobytes()))

    def clean_rings(self) -> None:
        rings = [r.ring for r in list(self.running.values()) if r.ring]
        for ring in rings:
            ring.clean(self.s.ring_minutes * 60)
        make_room(rings, self.s.ring_room())
        for folder in self.s.quick("ring").iterdir():
            if folder.name not in self.running:  # this camera was removed or switched off
                shutil.rmtree(folder, ignore_errors=True)

    def clean(self) -> None:
        free = shutil.disk_usage(self.s.data)
        for row in self.db.all("select id, path from wi.evidence where state = 'ready' and not keep and created_at < now() - make_interval(days => %s) limit 2000", (self.s.clip_days,)):
            (self.s.data / row["path"]).unlink(missing_ok=True)
            self.db.run("update wi.evidence set state = 'expired', path = null where id = %s", (row["id"],))
        if free.free < max(4e9, 0.05 * free.total):
            log.warning("the disk is almost full: %.1f GB left", free.free / 1e9)


def _source(row: dict[str, Any]) -> tuple[Any, ...]:
    """Where the pictures come from. Only when this changes, the camera has to be connected anew."""
    return tuple(row[k] for k in ("kind", "main_url", "sub_url", "channel"))
