"""A camera that sends us pictures, instead of one we fetch a stream from.

An old phone leaning at the door, the camera of a laptop, or a film somebody uploads: a browser (or the
film player) hands over one JPEG after the other. They are kept as files named by their time. That folder
is the short recording and the live picture at once, so everything behind it works exactly as with a
camera on the wall."""

from __future__ import annotations

import logging
import subprocess
import threading
import time
from bisect import bisect_left, bisect_right
from collections.abc import Iterator
from pathlib import Path

import cv2
import numpy as np

from ..config import Settings
from ..core.files import put
from .stream import Live, tool
from .stream import kill as end_process

log = logging.getLogger("wi.album")
OLD_S = 3.0  # an older picture is not "now"
CLIP_FPS = 10


class Album:
    """The last minutes of one such camera. Same use as `stream.Ring`."""

    def __init__(self, folder: Path, s: Settings):
        self.folder, self.s = folder, s
        folder.mkdir(parents=True, exist_ok=True)

    def start(self) -> None:
        """Nothing to fetch: the pictures come by themselves."""

    def stop(self) -> None: ...

    # --- in --------------------------------------------------------------------------------------------

    def add(self, picture: bytes, at: float) -> None:
        name = f"{round(at * 1000):013d}"
        try:
            put(self.folder / f"{name}.jpg", picture, brief=True)
        except FileNotFoundError:  # the folder was cleaned away while nobody used this camera
            self.folder.mkdir(parents=True, exist_ok=True)
            put(self.folder / f"{name}.jpg", picture, brief=True)
        put(self.folder / "newest", name.encode(), brief=True)

    # --- out ---------------------------------------------------------------------------------------------

    def newest(self) -> tuple[float, Path] | None:
        return newest_in(self.folder)

    def every(self) -> list[tuple[float, Path]]:
        return sorted((t, p) for p in self.folder.glob("*.jpg") if (t := time_of(p)) is not None)

    def files(self, start: float, end: float) -> list[tuple[float, Path]]:
        return [(t, p) for t, p in self.every() if start <= t <= end]

    def clean(self, keep_s: float) -> int:
        limit, count = time.time() - keep_s, 0
        for path in self.folder.iterdir():
            t = time_of(path) if path.suffix == ".jpg" else path.stat().st_mtime if path.suffix == ".part" else None
            if t is not None and t < limit:
                path.unlink(missing_ok=True)
                count += 1
        return count

    def _at(self, start: float, end: float, fps: float) -> Iterator[tuple[float, Path]]:
        """For every tick the picture that was newest then. Pictures from a phone do not come evenly."""
        have = self.files(start - 1.0, end + 0.5)
        times = [t for t, _ in have]
        inside = bisect_right(times, end) - bisect_left(times, start)
        if inside < 1:
            return
        for n in range(int((end - start) * fps) + 1):
            tick = start + n / fps
            i = max(0, bisect_right(times, tick) - 1)
            if abs(times[i] - tick) <= 2.0:
                yield tick, have[i][1]

    def stills(self, start: float, end: float, fps: float, width: int, height: int) -> Iterator[tuple[float, np.ndarray]]:
        """One picture for every tick, each only once."""
        last = None
        for _, path in self._at(start, end, fps):
            picture = read(path) if path != last else None
            last = path
            if picture is not None:
                yield time_of(path) or 0.0, fit(picture, width, height)

    def clip(self, start: float, end: float, to: Path, width: int = 1280) -> bool:
        """A small H.264 film that plays on every phone."""
        ticks = list(self._at(start, end, CLIP_FPS))
        if len(ticks) < 5:
            return False
        part = to.with_suffix(".part.mp4")
        command = [tool("ffmpeg", self.s), "-nostdin", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(CLIP_FPS), "-c:v", "mjpeg", "-i", "pipe:0", "-an", "-vf", f"scale='min({width},iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(part)]
        process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        assert process.stdin and process.stderr
        try:
            for _, path in ticks:
                process.stdin.write(path.read_bytes())
            process.stdin.close()
        except OSError:  # ffmpeg gave up, or a picture was cleaned away meanwhile
            process.stdin = None
        error = process.stderr.read().decode(errors="replace")
        if process.wait(60) != 0 or not part.exists():
            part.unlink(missing_ok=True)
            log.warning("clip: %s", error.strip()[-200:])
            return False
        part.replace(to)
        return True


def newest_in(folder: Path) -> tuple[float, Path] | None:
    try:
        name = (folder / "newest").read_text()
        return int(name) / 1000, folder / f"{name}.jpg"
    except (OSError, ValueError):
        return None


class Arriving(Live):
    """The newest picture of an album. Same use as `stream.Live`, but every picture has its exact time."""

    def __init__(self, album: Album, s: Settings, width: int, height: int):
        super().__init__(f"album {album.folder.name[:8]}", s, s.watch_fps, width, height)
        self.album = album
        self.turned = False  # the phone was turned: its pictures have another shape now

    def run(self) -> None:
        last = 0.0
        while not self.ending.wait(0.015):
            new = self.album.newest()
            if new is None or new[0] <= last or time.time() - new[0] > OLD_S:
                continue
            picture = read(new[1])
            if picture is None:
                continue
            last = new[0]
            h, w = picture.shape[:2]
            self.turned = abs(np.log(w / h * self.height / self.width)) > 0.03
            if not self.turned:
                self.keep(new[0], fit(picture, self.width, self.height))


class Player(threading.Thread):
    """Plays a recording into an album as if it happened now, again and again."""

    FPS = 8

    def __init__(self, film: Path, album: Album, s: Settings):
        super().__init__(name=f"film {film.stem[:8]}", daemon=True)
        self.film, self.album, self.s = film, album, s
        self._stop_playing = threading.Event()
        self._process: subprocess.Popen[bytes] | None = None

    def stop(self) -> None:
        self._stop_playing.set()
        if self._process:
            end_process(self._process)

    def run(self) -> None:
        # A phone film may be 4K and stand on its side: ffmpeg turns it, and Full HD is enough.
        size = "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"
        command = [tool("ffmpeg", self.s), "-nostdin", "-v", "error", "-re", "-i", str(self.film), "-an", "-vf", f"fps={self.FPS},{size}", "-c:v", "mjpeg", "-q:v", "4", "-pix_fmt", "yuvj420p", "-f", "image2pipe", "pipe:1"]
        while not self._stop_playing.is_set():
            self._process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
            count = 0
            for picture in _each_jpeg(self._process):
                self.album.add(picture, time.time())
                count += 1
                if self._stop_playing.is_set():
                    break
            end_process(self._process)
            if not count:
                log.warning("the film %s cannot be played", self.film.name)
            self._stop_playing.wait(1.0 if count else 20)


def _each_jpeg(process: subprocess.Popen[bytes]) -> Iterator[bytes]:
    """Cuts the endless output of ffmpeg into pictures. Inside a picture FF is always followed by 00."""
    assert process.stdout
    held = bytearray()
    while piece := process.stdout.read(1 << 16):
        held += piece
        while (end := held.find(b"\xff\xd9")) >= 0:
            yield bytes(held[: end + 2])
            del held[: end + 2]


def read(path: Path) -> np.ndarray | None:
    try:
        return cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    except (OSError, cv2.error):
        return None


def fit(picture: np.ndarray, width: int, height: int) -> np.ndarray:
    if picture.shape[:2] == (height, width):
        return picture
    return cv2.resize(picture, (width, height), interpolation=cv2.INTER_AREA if picture.shape[1] > width else cv2.INTER_LINEAR)


def time_of(path: Path) -> float | None:
    return int(path.stem) / 1000 if path.stem.isdigit() else None
