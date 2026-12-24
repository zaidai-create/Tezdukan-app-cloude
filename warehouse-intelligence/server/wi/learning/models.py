"""Which model files are in use. The factory models are the start; better ones from this site replace them."""

from __future__ import annotations

import contextlib
import hashlib
import json
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np

from ..config import Settings
from ..db import Database
from ..vision.carry import Head

if TYPE_CHECKING:
    from ..vision.watch import Models

FACTORY = {"detector": "detector", "carry": "carry"}


def file_of(folder: Path, task: str) -> Path:
    return folder / ("model.onnx" if task == "detector" else "head.npz")


def digest(path: Path) -> bytes:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").digest()


def register_factory(db: Database, s: Settings) -> None:
    """At install and after an update: put the shipped models on the list. A model trained here stays in use."""
    for task, name in FACTORY.items():
        folder = s.models / name
        file = file_of(folder, task)
        if not file.exists():
            continue
        sha = digest(file)
        if db.value("select 1 from wi.model where task = %s and sha256 = %s", (task, sha)):
            continue
        about: dict[str, Any] = {}
        with contextlib.suppress(FileNotFoundError):
            about = json.loads((folder / "about.json").read_text())
        with db.tx() as tx:
            active = tx.one("select id, origin from wi.model where task = %s and status = 'active'", (task,))
            use = active is None or active["origin"] == "factory"
            if use and active:
                tx.run("update wi.model set status = 'retired', retired_at = now() where id = %s", (active["id"],))
            row = tx.insert("model", {
                "task": task, "version": (tx.value("select max(version) from wi.model where task = %s", (task,)) or 0) + 1, "status": "active" if use else "retired", "origin": "factory",
                "path": f"factory:{name}", "sha256": sha, "metrics": about.get("metrics", {}), "settings": about.get("settings", {}),
            }, "id")
            if use:
                tx.run("update wi.model set activated_at = now() where id = %s", (row["id"],))


class Shelf:
    def __init__(self, db: Database, s: Settings):
        self.db, self.s = db, s
        self.active: dict[str, dict[str, Any]] = {}
        self.sure: dict[str, float | None] = {"yes": None, "no": None}

    def folder(self, path: str) -> Path:
        return self.s.models / path.removeprefix("factory:") if path.startswith("factory:") else self.s.data / path

    def current(self) -> dict[str, dict[str, Any]]:
        return {r["task"]: r for r in self.db.all("select * from wi.model where status = 'active'")}

    def load(self, streams: int = 1) -> Models:
        from ..vision.detector import Detector
        from ..vision.embed import Embedder
        from ..vision.watch import Models

        s = self.s
        self.streams = streams
        self.active = self.current()
        if missing := {"detector", "carry"} - self.active.keys():
            raise RuntimeError(f"No model for {', '.join(sorted(missing))}. Run `wi migrate` once.")
        self._thresholds()
        return Models(
            Detector(self.folder(self.active["detector"]["path"]), s.threads, s.backend, s.device, streams),
            Embedder(s.models / "embed", s.threads, s.backend, s.device, streams),
            Head.load(file_of(self.folder(self.active["carry"]["path"]), "carry")),
            str(self.active["carry"]["id"]), str(self.active["detector"]["id"]), self.factory_head(),
        )

    def factory_head(self) -> Head | None:
        file = file_of(self.s.models / FACTORY["carry"], "carry")
        return Head.load(file) if file.exists() else None

    def anchors(self) -> tuple[np.ndarray, np.ndarray] | None:
        """Examples with exact truth that came with the factory head: descriptions and answers."""
        file = self.s.models / FACTORY["carry"] / "anchors.npz"
        if not file.exists():
            return None
        with np.load(file, allow_pickle=False) as f:
            return f["x"].astype(np.float32), f["y"].astype(np.float64)

    def replay(self) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        from .eyes import read_replay

        return read_replay(self.s.models / FACTORY["detector"] / "replay")

    def training_start(self, model: dict[str, Any]) -> Path:
        """Full weights of a detector. Those of the shipped one are put together once and then kept."""
        from .pack import base_file, put_together

        folder = self.folder(model["path"])
        if (folder / "weights.pth").exists():
            return folder / "weights.pth"
        ready = self.s.folder("models/base") / f"factory-{model['sha256'].hex()[:12]}.pth"
        return ready if ready.exists() else put_together(folder, base_file(ready.parent), ready)

    def refresh(self, models: Models) -> bool:
        """Swaps in a newly promoted (or brought back) model. A broken file never replaces a working one."""
        from ..vision.detector import Detector

        now, changed = self.current(), False
        s = self.s
        if "carry" in now and str(now["carry"]["id"]) != models.head_id:
            models.head = Head.load(file_of(self.folder(now["carry"]["path"]), "carry"))
            models.head_id, changed = str(now["carry"]["id"]), True
        if "detector" in now and str(now["detector"]["id"]) != models.detector_id:
            models.detector = Detector(self.folder(now["detector"]["path"]), s.threads, s.backend, s.device, self.streams)
            models.detector_id, changed = str(now["detector"]["id"]), True
        self.active = now
        self._thresholds()
        return changed

    def _thresholds(self) -> None:
        found = self.active.get("carry", {}).get("settings", {})
        self.sure = {"yes": found.get("yes"), "no": found.get("no")}
