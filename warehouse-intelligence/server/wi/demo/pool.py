"""Short films for the demo: people who carry a carton through a small godown, and people who do not.

They are computer-made (see `films/NOTICE`). What the models say about each of them is not made up: the
films went through the same programs that watch real cameras."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import random
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from ..config import Settings
from ..db import Database, Tx
from ..learning.models import FACTORY, digest, file_of
from ..vision.carry import WIDTH, Head

FILMS = Path(__file__).parent / "films"
KINDS = {"snapshot": ("jpg", "image/jpeg"), "filmstrip": ("strip.jpg", "image/jpeg"), "clip": ("mp4", "video/mp4")}


@dataclass(frozen=True)
class Film:
    name: str
    real: bool
    seconds: float  # of the carry itself; the clip shows `lead` seconds before it
    lead: float
    length: float
    best: float
    score: float
    track: list[list[float]]
    features: np.ndarray
    direction: str | None = None  # in / out / inside
    camera: str | None = None
    live: list[list[Any]] = field(default_factory=list)  # what the models saw all along: [second, [[person, x0, y0, x1, y1, carries], …]]
    passed: list[list[Any]] = field(default_factory=list)  # who went through the door: [second, person, in/out, carries]


@dataclass(frozen=True)
class Still:
    """A quiet picture of one camera with the cartons the detector found in it."""

    name: str
    camera: str
    width: int
    height: int
    boxes: list[list[Any]]
    features: np.ndarray


@dataclass
class Pool:
    films: list[Film]
    stills: list[Still] = field(default_factory=list)
    head: Head | None = None
    model_id: str | None = None
    limits: dict[str, float | None] = field(default_factory=dict)
    files: dict[tuple[str, str], tuple[str, int, bytes] | None] = field(default_factory=dict)

    @classmethod
    def load(cls, s: Settings, folder: Path = FILMS) -> Pool:
        films: list[Film] = []
        stills: list[Still] = []
        if (folder / "films.json").exists():
            about = json.loads((folder / "films.json").read_text())
            with np.load(folder / "features.npz", allow_pickle=False) as f:
                films = [Film(x["name"], x["real"], x["seconds"], x["lead"], x["length"], x["best"], x["score"], x["track"], f[x["name"]].astype(np.float32), x.get("direction"), x.get("camera"), x.get("live", []), x.get("passed", [])) for x in about]
                stills = [Still(x["name"], x["camera"], x["width"], x["height"], x["boxes"], f[x["name"]]) for x in json.loads((folder / "stills.json").read_text())]
        pool = cls(films or [_drawn(i) for i in range(12)], stills)
        target = s.folder("demo")
        for y in stills:
            shutil.copyfile(folder / f"{y.name}.jpg", target / f"{y.name}.jpg")
        for x in films:
            for kind, (ending, _) in KINDS.items():
                source = folder / f"{x.name}.{ending}"
                if source.exists():
                    shutil.copyfile(source, target / source.name)
                    data = source.read_bytes()
                    pool.files[x.name, kind] = (f"demo/{source.name}", len(data), hashlib.sha256(data).digest())
        return pool

    def register(self, admin: Database, s: Settings) -> None:
        """Without a shipped model (a computer that only shows the demo) the films' own scores are used."""
        row = admin.one("select id from wi.model where task = 'carry' and status = 'active'")
        if row is None:
            about = {"name": "demo", "note": "scores of the films, no model file"}
            row = admin.insert("model", {"task": "carry", "version": 1, "status": "active", "origin": "factory", "path": f"factory:{FACTORY['carry']}", "sha256": hashlib.sha256(b"demo").digest(), "metrics": about, "activated_at": dt.datetime.now(dt.UTC)}, "id")
        self.refresh(admin, s)

    def refresh(self, db: Database, s: Settings) -> None:
        """After an evening of learning another model may be in use."""
        row = db.one("select id, path, sha256, settings from wi.model where task = 'carry' and status = 'active'")
        assert row
        if str(row["id"]) != self.model_id:
            folder = s.models / row["path"].removeprefix("factory:") if row["path"].startswith("factory:") else s.data / row["path"]
            file = file_of(folder, "carry")
            self.head = Head.load(file) if file.exists() and digest(file) == row["sha256"] else None
            self.model_id = str(row["id"])
        self.limits = {k: (row["settings"] or {}).get(k) for k in ("yes", "no")}

    def take(self, real: bool, dice: random.Random, direction: str | None = None, camera: str | None = None) -> Film:
        """A film that fits: the way somebody went matters most, then whether it shows a carton at all."""
        way = [f for f in self.films if (not direction or f.direction in (direction, None)) and (not camera or f.camera in (camera, None))] or self.films
        return dice.choice([f for f in way if f.real == real] or [f for f in self.films if f.real == real] or way)

    def seen(self, film: Film, dice: random.Random) -> tuple[float, str, bytes]:
        """No two carries look exactly the same: the description of the pictures varies a little."""
        noise = np.random.default_rng(dice.getrandbits(32)).normal(0, 1, film.features.shape).astype(np.float32)
        looks = film.features + noise * 0.3 * np.abs(film.features).mean()
        score = float(self.head(looks).max()) if self.head else film.score
        yes, no = self.limits.get("yes"), self.limits.get("no")
        verdict = "auto_yes" if yes is not None and score >= yes else "auto_no" if no is not None and score <= no else "pending"
        return score, verdict, looks.astype(np.float16).tobytes()

    def proof(self, tx: Tx, film: Film, movement: str, camera: str, at: dt.datetime, clip: bool = True) -> dict[str, Any]:
        """The three pieces of proof, as the camera process files them."""
        second = lambda s: at + dt.timedelta(seconds=s)  # noqa: E731
        spans = {"snapshot": (film.best, film.best), "filmstrip": (0.0, film.seconds), "clip": (-film.lead, film.length - film.lead)}
        out = {}
        for kind, (a, b) in spans.items():
            file = self.files.get((film.name, kind))
            row: dict[str, Any] = {"kind": kind, "camera_id": camera, "from_at": second(a), "to_at": second(b), "created_at": second(film.seconds + 5)}
            if kind == "clip" and not clip:
                row["state"] = "expired"
            elif file:
                row |= {"state": "ready", "path": file[0], "mime": KINDS[kind][1], "bytes": file[1], "sha256": file[2], "source": "live"}
            else:
                row |= {"state": "missing", "detail": "no recording of this moment"}
            key = tx.insert("evidence", row, "id")["id"]
            tx.run("insert into wi.evidence_link (evidence_id, type, id) values (%s, 'movement', %s)", (key, movement))
            out[{"snapshot": "snapshot_id", "filmstrip": "strip_id", "clip": "clip_id"}[kind]] = key
        return out

    def films_for_wanted(self, db: Database, dice: random.Random) -> int:
        """No camera program runs in the demo. Whoever asks for the video of a moment gets one of the films."""
        rows = db.all("""select e.id, e.kind::text as kind, c.name as camera, m.direction::text as direction from wi.evidence e join wi.camera c on c.id = e.camera_id
                         left join wi.evidence_link l on l.evidence_id = e.id and l.type = 'movement' left join wi.movement m on m.id = l.id where e.state = 'wanted' and e.to_at < now()""")
        for r in rows:
            film = self.take(r["direction"] is not None, dice, r["direction"], r["camera"])
            file = self.files.get((film.name, r["kind"]))
            if file:
                db.run("update wi.evidence set state = 'ready', path = %s, mime = %s, bytes = %s, sha256 = %s, source = 'recorder' where id = %s", (file[0], KINDS[r["kind"]][1], file[1], file[2], r["id"]))
            else:
                db.run("update wi.evidence set state = 'missing', detail = 'no recording of this moment' where id = %s", (r["id"],))
            db.run("select pg_notify('wi_live', %s)", (json.dumps({"kind": "evidence_ready", "evidence": str(r["id"])}),))
        return len(rows)


def _drawn(n: int) -> Film:
    """Stands in when the films are not installed (tests): numbers only, no pictures."""
    dice = np.random.default_rng(n)
    real = n % 3 != 0
    features = dice.normal(0.1 if real else -0.1, 0.05, (1, WIDTH)).astype(np.float32)
    track = [[round(t, 2), round(0.3 + 0.08 * t, 3), 0.3, round(0.42 + 0.08 * t, 3), 0.8, 0.8 if real else 0.5] for t in np.arange(0, 4, 0.2)]
    return Film(f"drawn-{n}", real, 3.8, 3.0, 9.8, 2.0, 0.55 + 0.04 * (n % 10) if real else 0.35 + 0.02 * n, track, features, ("out", "in", "inside")[n // 3 % 3] if real else None)
