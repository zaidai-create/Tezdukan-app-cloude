"""Reading and recording video. Decoding runs in separate ffmpeg programs: a broken stream can stop
one of them, never the whole system."""

from __future__ import annotations

import datetime as dt
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Protocol

import numpy as np

from ..config import Settings, hide_login

log = logging.getLogger("wi.stream")
SEGMENT_S = 10
NAME = "%Y%m%dT%H%M%S"
KEPT_AS_IT_IS = ("h264", "hevc")  # what a recording can hold without being made anew


def tool(name: str, s: Settings) -> str:
    """The video program of this computer, or the one that came along as a Python package."""
    return _tool(name, s.ffmpeg)


@lru_cache
def _tool(name: str, given: str) -> str:
    beside = Path(given).with_name(Path(given).name.replace("ffmpeg", name))
    if found := shutil.which(str(beside)) or shutil.which(name):
        return found
    if name == "ffmpeg":
        try:
            import imageio_ffmpeg

            return imageio_ffmpeg.get_ffmpeg_exe()
        except (ImportError, RuntimeError):
            pass
    return ""


def _input(url: str, s: Settings) -> list[str]:
    if url.startswith("rtsp://"):
        return ["-rtsp_transport", "tcp", "-timeout", "8000000", "-i", s.with_login(url)]
    if url.startswith(("http://", "https://")):  # camera programs for phones
        return ["-protocol_whitelist", "http,https,tls,tcp,crypto,httpproxy", "-rw_timeout", "8000000", "-i", s.with_login(url)]
    return ["-i", url]


def kill(process: subprocess.Popen[bytes]) -> None:
    process.kill()
    for pipe in (process.stdout, process.stderr):
        if pipe:
            pipe.close()
    process.wait()


def pictures(url: str, s: Settings, fps: float, width: int, height: int, live: bool = True) -> Iterator[np.ndarray]:
    """Decoded pictures, `fps` per second, until the stream ends or breaks."""
    speed = [] if "://" in url or not live else ["-re"]
    accel = ["-hwaccel", s.hwaccel] if s.hwaccel else []
    command = [tool("ffmpeg", s), "-nostdin", "-v", "error", *accel, *speed, *_input(url, s), "-an", "-vf", f"fps={fps},scale={width}:{height}:flags=area", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"]
    size = width * height * 3
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=size)
    assert process.stdout and process.stderr
    try:
        while True:
            data = process.stdout.read(size)
            if len(data) < size:
                break
            yield np.frombuffer(data, np.uint8).reshape(height, width, 3)
    finally:
        process.kill()
        error = process.stderr.read(2000).decode(errors="replace").strip()
        process.wait()
        if error:
            log.warning("stream: %s", hide_login(error.splitlines()[-1]))


class Live(threading.Thread):
    """Always holds the newest picture of one camera. Older ones are dropped, never queued: a slow
    computer sees fewer pictures, not old ones."""

    def __init__(self, url: str, s: Settings, fps: float, width: int, height: int):
        super().__init__(daemon=True, name=f"live {hide_login(url)[-24:]}")
        self.url, self.s, self.fps, self.width, self.height = url, s, fps, width, height
        self._lock = threading.Lock()
        self._picture: tuple[float, np.ndarray] | None = None
        self.ending = threading.Event()
        self.times: list[float] = []
        self.last_at = 0.0

    def run(self) -> None:
        wait = 1.0
        while not self.ending.is_set():
            began = time.time()
            for picture in pictures(self.url, self.s, self.fps, self.width, self.height):
                if self.ending.is_set():
                    return
                self.keep(time.time(), picture)
            wait = 1.0 if time.time() - began > 30 else min(wait * 2, 30)
            self.ending.wait(wait)

    def keep(self, at: float, picture: np.ndarray) -> None:
        now = time.time()
        with self._lock:
            self._picture, self.last_at = (at, picture), now
            self.times = [t for t in self.times if now - t < 10] + [now]

    def take(self) -> tuple[float, np.ndarray] | None:
        """The newest picture, once."""
        with self._lock:
            picture, self._picture = self._picture, None
            return picture

    @property
    def measured_fps(self) -> float:
        now = time.time()
        return len([t for t in self.times if now - t < 10]) / 10

    def stop(self) -> None:
        self.ending.set()


class Ring:
    """The last minutes of one camera in full quality, in ten-second files. Copied, not re-encoded, so
    it costs almost no computing power."""

    def __init__(self, folder: Path, url: str, s: Settings):
        self.folder, self.url, self.s = folder, url, s
        folder.mkdir(parents=True, exist_ok=True)
        self._stop = threading.Event()
        self._process: subprocess.Popen[bytes] | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, daemon=True, name=f"ring {self.folder.name[:8]}")
        self._thread.start()

    def _run(self) -> None:
        wait = 1.0
        while not self._stop.is_set():
            began = time.time()
            how = ["-c", "copy"] if (seen := about(self.url, self.s)) is None or seen.codec in KEPT_AS_IT_IS else ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-g", "20", "-pix_fmt", "yuv420p"]
            command = [tool("ffmpeg", self.s), "-nostdin", "-v", "error", *_input(self.url, self.s), "-map", "0:v:0", *how, "-f", "segment", "-segment_time", str(SEGMENT_S), "-segment_format", "mpegts", "-segment_format_options", "flush_packets=1", "-reset_timestamps", "1", "-strftime", "1", str(self.folder / f"{NAME}.ts")]
            self._process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env={**os.environ, "TZ": "UTC0"})
            _, error = self._process.communicate()
            if self._stop.is_set():
                return
            if error:
                log.warning("recording: %s", hide_login(error.decode(errors="replace").strip().splitlines()[-1]))
            wait = 1.0 if time.time() - began > 30 else min(wait * 2, 30)
            self._stop.wait(wait)

    def stop(self) -> None:
        self._stop.set()
        if self._process:
            self._process.terminate()

    def every(self) -> list[tuple[float, Path]]:
        return sorted((t, p) for p in self.folder.glob("*.ts") if (t := _time_of(p)) is not None)

    def files(self, start: float, end: float) -> list[tuple[float, Path]]:
        """The files that hold this time span with the moment each one begins, oldest first."""
        every = [(t, p) for t, p in self.every() if start - 60 < t < end + 2]
        exact: list[tuple[float, Path, float]] = []
        for named, path in every:
            try:
                info = path.stat()
            except FileNotFoundError:
                continue
            if not info.st_size:
                continue
            # A name holds whole seconds only. The moment the file before it was finished is exact. The
            # first file after a start has none before it: count back from its newest picture.
            before = exact[-1][2] if exact else -1.0
            if abs(before - named - 0.5) >= 1.5:
                before = info.st_mtime - (_length(path, self.s) or info.st_mtime - named - 0.5)
            exact.append((before, path, info.st_mtime))
        return [(t, p) for t, p, done in exact if t < end and done > start]

    def clean(self, keep_s: float) -> int:
        limit, count = time.time() - keep_s, 0
        for path in self.folder.glob("*.ts"):
            t = _time_of(path)
            if t is None or t < limit:
                path.unlink(missing_ok=True)
                count += 1
        return count

    def clip(self, start: float, end: float, to: Path, width: int = 1280) -> bool:
        """A small H.264 film that plays on every phone. False when the ring does not hold this time."""
        with self._joined(start, end) as (names, offset):
            if not names:
                return False
            return encode(self.s, ["-f", "concat", "-safe", "0", "-i", names], offset, end - start, to, width)

    def stills(self, start: float, end: float, fps: float, width: int, height: int) -> Iterator[tuple[float, np.ndarray]]:
        """Full-quality pictures from the ring: for reading labels and for sharp evidence pictures.
        One at a time, because a few seconds of 4-megapixel video would fill the memory."""
        with self._joined(start, end) as (names, offset):
            if not names:
                return
            yield from decoded(self.s, ["-f", "concat", "-safe", "0", "-i", names], offset, end - start, start, fps, width, height)

    def _joined(self, start: float, end: float) -> _List:
        return _List(self.files(start, end), start)


class Recording(Protocol):
    """The last minutes of one camera: `Ring` for a stream, `Album` for pictures that are sent to us."""

    folder: Path

    def start(self) -> None: ...
    def stop(self) -> None: ...
    def every(self) -> list[tuple[float, Path]]: ...
    def clean(self, keep_s: float) -> int: ...
    def clip(self, start: float, end: float, to: Path, width: int = 1280) -> bool: ...
    def stills(self, start: float, end: float, fps: float, width: int, height: int) -> Iterator[tuple[float, np.ndarray]]: ...


def _size(path: Path) -> int:
    try:
        return path.stat().st_size
    except OSError:
        return 0


def make_room(rings: Sequence[Recording], room: float) -> int:
    """All recordings together stay below `room` bytes: the oldest files go first."""
    files = sorted((t, _size(p), p) for r in rings for t, p in r.every())
    over, count = sum(size for _, size, _ in files) - room, 0
    for _, size, path in files:
        if over <= 0:
            break
        path.unlink(missing_ok=True)
        over, count = over - size, count + 1
    return count


class _List:
    """A temporary play list for ffmpeg's concat reader."""

    def __init__(self, files: Sequence[tuple[float, Path]], start: float):
        self.files, self.start, self._file = files, start, None

    def __enter__(self) -> tuple[str, float]:
        if not self.files:
            return "", 0.0
        self._file = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
        self._file.write("".join(f"file '{p.absolute().as_posix()}'\n" for _, p in self.files))
        self._file.close()
        return self._file.name, max(0.0, self.start - self.files[0][0])

    def __exit__(self, *_: object) -> None:
        if self._file:
            Path(self._file.name).unlink(missing_ok=True)


def decoded(s: Settings, source: list[str], offset: float, length: float, start: float, fps: float, width: int, height: int) -> Iterator[tuple[float, np.ndarray]]:
    command = [tool("ffmpeg", s), "-nostdin", "-v", "error", *source, "-ss", f"{offset:.3f}", "-t", f"{length:.3f}", "-an", "-vf", f"fps={fps},scale={width}:{height}:flags=area", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"]
    size = width * height * 3
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=size)
    assert process.stdout
    try:
        n = 0
        while len(data := process.stdout.read(size)) == size:
            yield start + n / fps, np.frombuffer(data, np.uint8).reshape(height, width, 3)
            n += 1
    finally:
        process.kill()
        process.wait()


def encode(s: Settings, source: list[str], offset: float, length: float, to: Path, width: int) -> bool:
    part = to.with_suffix(".part.mp4")
    command = [tool("ffmpeg", s), "-nostdin", "-v", "error", "-y", *source, "-ss", f"{offset:.3f}", "-t", f"{length:.3f}", "-an", "-vf", f"scale='min({width},iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(part)]
    result = subprocess.run(command, capture_output=True, check=False, timeout=180)
    if result.returncode != 0 or not part.exists() or part.stat().st_size < 2000:
        part.unlink(missing_ok=True)
        log.warning("clip: %s", hide_login(result.stderr.decode(errors="replace").strip()[-200:]))
        return False
    part.replace(to)
    return True


def _length(path: Path, s: Settings) -> float | None:
    """Seconds between the first and the newest picture of a file that may still be growing."""
    if probe := tool("ffprobe", s):
        command = [probe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]
        try:
            return float(subprocess.run(command, capture_output=True, timeout=10, check=False).stdout)
        except (subprocess.TimeoutExpired, ValueError):
            return None
    told = re.search(r"Duration: (\d+):(\d+):([\d.]+)", _said(["-i", str(path)], s))
    return int(told[1]) * 3600 + int(told[2]) * 60 + float(told[3]) if told else None


def _time_of(path: Path) -> float | None:
    if not re.fullmatch(r"\d{8}T\d{6}", path.stem):
        return None
    return dt.datetime.strptime(path.stem, NAME).replace(tzinfo=dt.UTC).timestamp()


@dataclass(frozen=True)
class Stream:
    width: int
    height: int
    fps: float
    codec: str


def about(url: str, s: Settings) -> Stream | None:
    """What a stream or a film consists of, or None when it cannot be opened."""
    if not (probe := tool("ffprobe", s)):
        return understood(_said(_input(url, s), s))
    command = [probe, "-v", "error", *_input(url, s)[:-2], "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,avg_frame_rate", "-of", "csv=p=0", s.with_login(url)]
    try:
        out = subprocess.run(command, capture_output=True, timeout=20, check=False).stdout.decode().strip().splitlines()[0].split(",")
        n, _, d = out[3].partition("/")
        return Stream(int(out[1]), int(out[2]), float(n) / float(d or 1) if float(d or 1) else 0.0, out[0])
    except (subprocess.TimeoutExpired, ValueError, IndexError):
        return None


def understood(text: str) -> Stream | None:
    """Reads what ffmpeg itself tells about a file. The small package has no ffprobe."""
    line = next((x for x in text.splitlines() if re.search(r"Stream #\d.*: Video: ", x)), "")
    codec, size, fps = re.search(r"Video: (\w+)", line), re.search(r"[ ,](\d{2,5})x(\d{2,5})[ ,]", line), re.search(r"([\d.]+) (?:fps|tbr)", line)
    return Stream(int(size[1]), int(size[2]), float(fps[1]) if fps else 0.0, codec[1]) if codec and size else None


def _said(source: list[str], s: Settings) -> str:
    try:
        return subprocess.run([tool("ffmpeg", s), "-nostdin", "-hide_banner", *source], capture_output=True, timeout=20, check=False).stderr.decode(errors="replace")
    except (subprocess.TimeoutExpired, OSError):
        return ""


def size_of(url: str, s: Settings) -> tuple[int, int, float] | None:
    """Width, height and pictures per second."""
    seen = about(url, s)
    return (seen.width, seen.height, seen.fps) if seen else None
