"""Films as cameras: a pretend recorder plays them, and the real camera program watches.

    wi demo --films FOLDER      one folder per camera, or files called NAME.main.mp4 and NAME.sub.mp4

Nothing of the seeing is pretended here. What the screens show came out of the same programs that watch a
real recorder, at the speed of this computer."""

from __future__ import annotations

import json
import logging
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import SecretStr

from ..config import Settings
from ..db import Database
from .recorder import Channel, Film, Recorder

log = logging.getLogger("wi.demo")


@dataclass(frozen=True)
class Reel:
    """The films of one camera. `view` may hold {"zones": {place: shape}, "gate_line": {…}}."""

    name: str
    main: Path
    sub: Path
    view: dict[str, Any] = field(default_factory=dict)


def ready(source: Path, folder: Path, main: str = "1280x720", sub: str = "704x396", fps: int = 15) -> Reel:
    """Any film as the two streams a recorder sends: one key picture a second, no pictures that wait for later ones."""
    folder.mkdir(parents=True, exist_ok=True)
    out = Reel(folder.name, folder / "main.mp4", folder / "sub.mp4")
    common = ["-an", "-r", str(fps), "-c:v", "libx264", "-preset", "veryfast", "-bf", "0", "-g", str(fps), "-sc_threshold", "0", "-pix_fmt", "yuv420p"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-s", main, *common, "-crf", "22", out.main, "-s", sub, *common, "-b:v", "512k", out.sub], check=True)
    return out


def reels(folder: Path) -> list[Reel]:
    """What lies in the folder. A camera without a light stream gets one made."""
    out = []
    for main in sorted([*folder.glob("*.main.mp4"), *folder.glob("*/main.mp4")]):
        single = main.name != "main.mp4"
        name = main.name.removesuffix(".main.mp4") if single else main.parent.name
        sub = main.with_name(f"{name}.sub.mp4" if single else "sub.mp4")
        view = main.with_name(f"{name}.json" if single else "view.json")
        out.append(Reel(name, main, sub if sub.exists() else ready(main, folder / "made" / name).sub, json.loads(view.read_text()) if view.exists() else {}))
    return out


class Stage:
    """Takes the place of the pretend pictures. Cameras of the demo that have no film are switched off."""

    def __init__(self, db: Database, s: Settings, films: Path | list[Reel]):
        self.db = db
        self.reels = films if isinstance(films, list) else reels(films)
        if not self.reels:
            raise SystemExit(f"No films in {films}. Expected FOLDER/CAMERA/main.mp4 or FOLDER/CAMERA.main.mp4")
        self.recorder = Recorder([Channel(r.name, Film.load([r.main]), Film.load([r.sub]), r.main) for r in self.reels])
        self.s = s
        self.vision: Any = None

    def start(self) -> None:
        from ..vision.service import Vision

        self.recorder.start()
        self.s = self.s.model_copy(update={"nvr_user": self.recorder.user, "nvr_password": SecretStr(self.recorder.password), "nvr_http_port": self.recorder.http_port})
        self._connect()
        self.vision = Vision(self.db, self.s)
        self.vision.start()
        log.info("%d films run as cameras; %s", len(self.reels), self.s.device)

    def stop(self) -> None:
        if self.vision:
            self.vision.stop()
        self.recorder.stop()

    def _connect(self) -> None:
        admin = Database(self.s.admin_db, max_size=1).open()
        try:
            cameras = {r["name"]: r["id"] for r in admin.all("select id, name from wi.camera order by is_gate desc, name")}
            zones = {r["name"]: r["id"] for r in admin.all("select id, name from wi.zone")}
            free = [n for n in cameras if n not in {r.name for r in self.reels}]
            admin.run("update wi.camera set enabled = false")
            for i, reel in enumerate(self.reels):
                name = reel.name if reel.name in cameras else free.pop(0) if free else None
                url = f"rtsp://127.0.0.1:{self.recorder.rtsp_port}/cam/realmonitor?channel={i + 1}&subtype="
                row = {"channel": i + 1, "kind": "dahua", "main_url": url + "0", "sub_url": url + "1", "enabled": True}
                if name is None:
                    key = admin.insert("camera", {"name": reel.name, **row}, "id")["id"]
                else:
                    key = cameras[name]
                    admin.update("camera", key, row)
                if reel.view:
                    admin.run("delete from wi.camera_zone where camera_id = %s", (key,))
                    for place, shape in reel.view.get("zones", {}).items():
                        admin.insert("camera_zone", {"camera_id": key, "zone_id": zones[place], "shape": shape}, "camera_id")
                    admin.update("camera", key, {"gate_line": reel.view.get("gate_line"), "floor_points": None})
        finally:
            admin.close()
