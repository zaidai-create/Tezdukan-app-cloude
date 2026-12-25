"""Cuts the proof for a movement out of the recorded video: one sharp picture, a strip of pictures for
a quick look on a phone, a short clip, and the printed labels near the person."""

from __future__ import annotations

import datetime as dt
import logging
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from ..config import Settings
from .dahua import Dahua, place_in
from .geometry import Box
from .stream import Ring, encode
from .tags import BADGE, CARTON, Tag, TagReader

log = logging.getLogger("wi.evidence")
PAD_S = 3.0
STRIP = 5


@dataclass
class Label:
    """One printed tag, read in several pictures."""

    family: str
    number: int
    times: list[float] = field(default_factory=list)
    places: list[tuple[float, float]] = field(default_factory=list)  # 0..1 of the picture
    margin: float = 0.0
    carried: bool = False  # it moved together with the person


@dataclass
class Close:
    snapshot: bytes | None = None
    strip: bytes | None = None
    labels: list[Label] = field(default_factory=list)
    pictures: int = 0


def box_at(track: Sequence[Sequence[float]], at: float) -> tuple[float, float, float, float]:
    times = [q[0] for q in track]
    return tuple(float(np.interp(at, times, [q[i] for q in track])) for i in range(1, 5))  # type: ignore[return-value]


def look_closer(frames: Iterable[tuple[float, np.ndarray]], track: Sequence[Sequence[float]], best_at: float, reader: TagReader | None) -> Close:
    """One pass over full-quality pictures of a carry."""
    out = Close()
    start, end = track[0][0], track[-1][0]
    moments = np.linspace(start, end, STRIP)
    near: list[tuple[float, np.ndarray] | None] = [None] * STRIP
    snap: tuple[float, np.ndarray] | None = None
    labels: dict[tuple[str, int], Label] = {}
    for at, picture in frames:
        out.pictures += 1
        h, w = picture.shape[:2]
        box = box_at(track, at)
        if snap is None or abs(at - best_at) < snap[0]:
            snap = (abs(at - best_at), picture.copy())
        for i, moment in enumerate(moments):
            held = near[i]
            if held is None or abs(at - moment) < held[0]:
                near[i] = (abs(at - moment), _portrait(picture, box))
        if reader is not None:
            x0, y0, x1, y1 = box[0] * w, box[1] * h, box[2] * w, box[3] * h
            tall = y1 - y0
            for t in reader(picture, (x0 - 0.6 * tall, y0 - 0.2 * tall, x1 + 0.6 * tall, y1 + 0.15 * tall)):
                seen = labels.setdefault((t.family, t.number), Label(t.family, t.number))
                seen.times.append(at)
                seen.places.append((t.x / w, t.y / h))
                seen.margin = max(seen.margin, t.margin)
    if snap is not None:
        out.snapshot = jpeg(snap[1], 88, 1920)
    strip = [c[1] for c in near if c]
    if strip:
        gap = np.full((strip[0].shape[0], 6, 3), 255, np.uint8)
        row = [part for crop in strip for part in (crop, gap)][:-1]
        out.strip = jpeg(np.hstack(row), 80)
    # One reading may be an error. Two separate pictures with the same number are not.
    out.labels = [label for label in labels.values() if len(label.times) >= 2]
    for label in out.labels:
        label.carried = moves_along(label, track)
    return out


def moves_along(label: Label, track: Sequence[Sequence[float]]) -> bool:
    """A label on a shelf stays where it is while the person walks past. A carried one comes along."""
    a, b = label.times[0], label.times[-1]
    best = 0.0
    for i, t in enumerate(label.times):
        for j in range(i + 1, len(label.times)):
            p, q = _middle(box_at(track, t)), _middle(box_at(track, label.times[j]))
            far = float(np.hypot((q[0] - p[0]) * 16 / 9, q[1] - p[1]))
            if far > best:
                best, a, b = far, t, label.times[j]
    box = box_at(track, a)
    if best < 0.4 * (box[3] - box[1]):
        return False  # the person hardly moved between the readings: nothing can be said
    i, j = label.times.index(a), label.times.index(b)
    p, q = _middle(box_at(track, a)), _middle(box_at(track, b))
    walked = np.array([(q[0] - p[0]) * 16 / 9, q[1] - p[1]])
    went = np.array([(label.places[j][0] - label.places[i][0]) * 16 / 9, label.places[j][1] - label.places[i][1]])
    return bool(np.dot(went, walked) / np.dot(walked, walked) > 0.6 and np.linalg.norm(went - walked) < 0.5 * np.linalg.norm(walked))


def scan_labels(picture: np.ndarray, reader: TagReader) -> list[Tag]:
    """Labels standing still in the whole picture."""
    return reader(picture)


def _middle(box: Box) -> tuple[float, float]:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def _portrait(picture: np.ndarray, box: Box, width: int = 300, height: int = 400) -> np.ndarray:
    h, w = picture.shape[:2]
    cx, cy = _middle((box[0] * w, box[1] * h, box[2] * w, box[3] * h))
    tall = min(max(1.6 * (box[3] - box[1]) * h, 60.0), float(h))
    wide = min(tall * width / height, float(w))
    x0 = int(np.clip(cx - wide / 2, 0, w - wide))
    y0 = int(np.clip(cy - tall / 2, 0, h - tall))
    cut = picture[y0 : y0 + int(tall), x0 : x0 + int(wide)]
    return cv2.resize(cut, (width, height), interpolation=cv2.INTER_AREA if cut.shape[0] > height else cv2.INTER_CUBIC)


def jpeg(picture: np.ndarray, quality: int, widest: int | None = None) -> bytes:
    if widest and picture.shape[1] > widest:
        picture = cv2.resize(picture, (widest, round(picture.shape[0] * widest / picture.shape[1])), interpolation=cv2.INTER_AREA)
    ok, data = cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise ValueError("The picture could not be saved.")
    return data.tobytes()


class Recorder:
    """The long recording on the NVR, for moments our own ring no longer holds."""

    def __init__(self, main_url: str, s: Settings):
        self.s = s
        place = place_in(main_url)
        self.channel = place[2] if place else 0
        self.box = Dahua(place[0], s.nvr_user, s.nvr_password.get_secret_value(), s.nvr_http_port, place[1]) if place and s.nvr_user else None
        self._ahead: dt.timedelta | None = None

    def ahead(self) -> dt.timedelta:
        """The recorder's local time minus UTC. Measured, so neither its time zone nor a wrong clock matters."""
        if self._ahead is None:
            assert self.box
            self._ahead = self.box.clock() - dt.datetime.now(dt.UTC).replace(tzinfo=None)
        return self._ahead

    def clock_error(self) -> float | None:
        """Seconds the recorder's clock is wrong, assuming a time zone in half-hour steps."""
        if not self.box:
            return None
        self._ahead = None
        seconds = self.ahead().total_seconds()
        return seconds - round(seconds / 1800) * 1800

    def clip(self, start: float, end: float, to: Path, width: int = 1280) -> bool:
        if not self.box:
            return False
        a, b = (dt.datetime.fromtimestamp(t, dt.UTC).replace(tzinfo=None) + self.ahead() for t in (start, end))
        raw = to.with_suffix(".dav")
        try:
            if self.box.download(self.channel, a, b, raw) > 2000 and encode(self.s, ["-i", str(raw)], 0, end - start + 2, to, width):
                return True
        except Exception as error:  # older and newer firmware differ here: try the other way
            log.info("download from the recorder failed: %s", type(error).__name__)
        finally:
            raw.unlink(missing_ok=True)
        url = self.s.with_login(self.box.playback_url(self.channel, a, b))
        return encode(self.s, ["-rtsp_transport", "tcp", "-timeout", "10000000", "-i", url], 0, end - start + 2, to, width)


def clip(ring: Ring | None, recorder: Recorder | None, start: float, end: float, to: Path) -> str | None:
    """Where the clip came from, or None when neither place has this moment."""
    to.parent.mkdir(parents=True, exist_ok=True)
    if ring and ring.clip(start, end, to):
        return "live"
    if recorder and recorder.clip(start, end, to):
        return "recorder"
    return None


__all__ = ["BADGE", "CARTON", "Close", "Label", "Recorder", "clip", "jpeg", "look_closer", "moves_along", "scan_labels"]
