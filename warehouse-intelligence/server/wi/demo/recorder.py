"""A pretend Dahua recorder: RTSP live and playback with digest login, and the web commands we use.

It plays video files as cameras, in the same way and at the same addresses as a real NVR, so the
whole system can be tested end to end without hardware. It speaks only what our own client needs:
RTSP over TCP with H.264."""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import re
import secrets
import socket
import socketserver
import subprocess
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit


@dataclass
class Film:
    """One video file as ready-to-send H.264 pictures. `pictures[i]` holds the NAL units of picture i."""

    fps: float
    pictures: list[list[bytes]]
    keys: list[int]
    sps: bytes
    pps: bytes

    @property
    def seconds(self) -> float:
        return len(self.pictures) / self.fps

    @classmethod
    def load(cls, files: list[Path]) -> Film:
        pictures: list[list[bytes]] = []
        fps = 0.0
        for file in files:
            rate = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", file], capture_output=True, check=True).stdout.decode()
            n, _, d = rate.strip().strip(",").partition("/")
            fps = float(n) / float(d or 1)
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", file, "-c:v", "copy", "-bsf:v", "h264_mp4toannexb,h264_metadata=aud=insert", "-f", "h264", "pipe:1"], capture_output=True, check=True).stdout
            for nal in re.split(rb"\x00\x00\x00\x01|\x00\x00\x01", raw)[1:]:
                kind = nal[0] & 31
                if kind == 9:
                    pictures.append([])
                elif pictures and kind != 6:
                    pictures[-1].append(nal)
        find = lambda k: next(n for p in pictures for n in p if n[0] & 31 == k)  # noqa: E731
        keys = [i for i, p in enumerate(pictures) if any(n[0] & 31 == 5 for n in p)]
        return cls(fps, pictures, keys, find(7), find(8))


@dataclass
class Channel:
    name: str
    main: Film
    sub: Film
    snapshot: Path | None = None  # file to cut still pictures from
    online: bool = True


@dataclass
class Recorder:
    """`started` is the moment the first picture of every film stands for; films repeat for ever."""

    channels: list[Channel]
    user: str = "viewer"
    password: str = "view-only-1"
    clock_offset_s: float = 0.0
    loadfile_works: bool = True
    started: float = field(default_factory=time.time)
    speed: float = 1.0
    _servers: list[socketserver.BaseServer] = field(default_factory=list)
    rtsp_port: int = 0
    http_port: int = 0

    def start(self, rtsp_port: int = 0, http_port: int = 0, host: str = "127.0.0.1") -> Recorder:
        recorder = self

        class Rtsp(socketserver.StreamRequestHandler):
            def handle(self) -> None:
                _Talk(recorder, self).run()

        class Server(socketserver.ThreadingTCPServer):
            daemon_threads = True
            allow_reuse_address = True

        class Http(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_GET(self) -> None:
                recorder._web(self)

            def log_message(self, *_: object) -> None: ...

        a, b = Server((host, rtsp_port), Rtsp), ThreadingHTTPServer((host, http_port), Http)
        b.daemon_threads = True
        self.rtsp_port, self.http_port = a.server_address[1], b.server_address[1]
        self._servers = [a, b]
        for server in self._servers:
            threading.Thread(target=server.serve_forever, daemon=True).start()
        return self

    def stop(self) -> None:
        for server in self._servers:
            server.shutdown()
            server.server_close()

    def position(self, film: Film, at: float) -> int:
        """Which picture of the film belongs to this moment."""
        return int((at - self.started) * self.speed * film.fps) % len(film.pictures)

    # --- digest login (RFC 2069 / 2617), the kind Dahua uses ---------------------------------
    realm = "Login to WI-TEST-0001"

    def allowed(self, method: str, header: str | None, nonces: set[str]) -> bool:
        if not header or not header.lower().startswith("digest "):
            return False
        p = dict(re.findall(r'(\w+)="?([^",]*)"?', header[7:]))
        md5 = lambda s: hashlib.md5(s.encode()).hexdigest()  # noqa: E731
        a1, a2 = md5(f"{self.user}:{self.realm}:{self.password}"), md5(f"{method}:{p.get('uri', '')}")
        want = md5(f"{a1}:{p.get('nonce')}:{p.get('nc')}:{p.get('cnonce')}:{p.get('qop')}:{a2}") if p.get("qop") else md5(f"{a1}:{p.get('nonce')}:{a2}")
        return p.get("username") == self.user and p.get("nonce") in nonces and secrets.compare_digest(want, p.get("response", ""))

    # --- web commands ------------------------------------------------------------------------
    _nonces: set[str] = field(default_factory=set)

    def _web(self, h: BaseHTTPRequestHandler) -> None:
        if not self.allowed("GET", h.headers.get("Authorization"), self._nonces):
            nonce = secrets.token_hex(8)
            self._nonces.add(nonce)
            h.send_response(401)
            h.send_header("WWW-Authenticate", f'Digest realm="{self.realm}", qop="auth", nonce="{nonce}", opaque="x"')
            h.send_header("Content-Length", "0")
            h.end_headers()
            return
        parts = urlsplit(h.path)
        q = {k: v[0] for k, v in parse_qs(parts.query).items()}
        name, action = parts.path.rsplit("/", 1)[-1], q.get("action", "")
        now = dt.datetime.fromtimestamp(time.time() + self.clock_offset_s)
        body, kind = b"", "text/plain"
        if name == "magicBox.cgi" and action == "getSystemInfo":
            body = b"deviceType=DHI-NVR4108HS-4KS2\r\nserialNumber=WI-TEST-0001\r\n"
        elif name == "configManager.cgi" and q.get("name") == "ChannelTitle":
            body = "".join(f"table.ChannelTitle[{i}].Name={c.name}\r\n" for i, c in enumerate(self.channels)).encode()
        elif name == "global.cgi" and action == "getCurrentTime":
            body = f"result={now:%Y-%m-%d %H:%M:%S}\r\n".encode()
        elif name == "snapshot.cgi":
            body, kind = self._snapshot(self.channels[int(q.get("channel", 1)) - 1]), "image/jpeg"
        elif name == "loadfile.cgi":
            body, kind = self._loadfile(q) if self.loadfile_works else b"", "application/octet-stream"
        else:
            h.send_error(404)
            return
        h.send_response(200)
        h.send_header("Content-Type", kind)
        h.send_header("Content-Length", str(len(body)))
        h.end_headers()
        h.wfile.write(body)

    def _snapshot(self, c: Channel) -> bytes:
        film = c.main
        i = self.position(film, time.time())
        key = max([k for k in film.keys if k <= i], default=film.keys[0])
        raw = b"".join(b"\0\0\0\1" + n for n in [film.sps, film.pps, *film.pictures[key]])
        return subprocess.run(["ffmpeg", "-v", "error", "-f", "h264", "-i", "pipe:0", "-frames:v", "1", "-f", "mjpeg", "-q:v", "3", "pipe:1"], input=raw, capture_output=True, check=False).stdout

    def _loadfile(self, q: dict[str, str]) -> bytes:
        film = self.channels[int(q.get("channel", 1)) - 1].main
        a, b = (dt.datetime.strptime(unquote(q[k]), "%Y-%m-%d %H:%M:%S").timestamp() - self.clock_offset_s for k in ("startTime", "endTime"))
        return b"".join(b"\0\0\0\1" + n for p in self.recording(film, a, b) for n in p)

    def recording(self, film: Film, start: float, end: float) -> list[list[bytes]]:
        """Like a real recorder, a recording starts at the key picture before the asked moment."""
        i = self.position(film, start)
        key = max([k for k in film.keys if k <= i], default=film.keys[-1])
        first = i - key if key <= i else i + len(film.pictures) - key
        count = int(max(0.0, end - start) * film.fps) + first
        return [film.pictures[(key + k) % len(film.pictures)] for k in range(count)]


class _Talk:
    """One RTSP connection."""

    def __init__(self, recorder: Recorder, handler: socketserver.StreamRequestHandler):
        self.r, self.h = recorder, handler
        self.nonces: set[str] = set()
        self.film: Film | None = None
        self.channel: Channel | None = None
        self.span: tuple[float, float] | None = None
        self.lock = threading.Lock()
        self.alive = True

    def run(self) -> None:
        self.h.request.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        try:
            while self.alive and (line := self.h.rfile.readline()):
                if line[:1] == b"$":  # the player's own reports, sent between requests
                    head = line[1:4] if len(line) >= 4 else self.h.rfile.read(3)
                    self.h.rfile.read(max(0, int.from_bytes(head[1:3], "big") - max(0, len(line) - 4)))
                    continue
                if not line.strip():
                    continue
                method, url, _ = line.decode(errors="replace").split(" ", 2)
                headers = {}
                while (raw := self.h.rfile.readline().decode(errors="replace").strip()) != "":
                    k, _, v = raw.partition(":")
                    headers[k.strip().lower()] = v.strip()
                self.answer(method, url, headers)
        except (OSError, ValueError):
            pass
        finally:
            self.alive = False

    def send(self, cseq: str, status: str = "200 OK", extra: list[str] | None = None, body: str = "") -> None:
        lines = [f"RTSP/1.0 {status}", f"CSeq: {cseq}", *(extra or [])]
        if body:
            lines.append(f"Content-Length: {len(body)}")
        with self.lock:
            self.h.wfile.write(("\r\n".join(lines) + "\r\n\r\n" + body).encode())

    def answer(self, method: str, url: str, headers: dict[str, str]) -> None:
        cseq = headers.get("cseq", "0")
        if method == "OPTIONS":
            return self.send(cseq, extra=["Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN, GET_PARAMETER"])
        if not self.r.allowed(method, headers.get("authorization"), self.nonces):
            nonce = secrets.token_hex(8)
            self.nonces.add(nonce)
            return self.send(cseq, "401 Unauthorized", [f'WWW-Authenticate: Digest realm="{self.r.realm}", nonce="{nonce}"'])
        if method == "DESCRIBE":
            if not self.choose(url):
                return self.send(cseq, "404 Not Found")
            f = self.film
            assert f
            sets = ",".join(base64.b64encode(x).decode() for x in (f.sps, f.pps))
            sdp = f"v=0\r\no=- 0 0 IN IP4 0.0.0.0\r\ns=Media Server\r\nc=IN IP4 0.0.0.0\r\nt=0 0\r\na=control:*\r\nm=video 0 RTP/AVP 96\r\na=control:trackID=0\r\na=framerate:{f.fps:.2f}\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 packetization-mode=1;profile-level-id={f.sps[1:4].hex()};sprop-parameter-sets={sets}\r\n"
            return self.send(cseq, extra=["Content-Type: application/sdp", f"Content-Base: {url}/"], body=sdp)
        if method == "SETUP":
            if "TCP" not in headers.get("transport", ""):
                return self.send(cseq, "461 Unsupported Transport")
            return self.send(cseq, extra=["Session: 1001;timeout=60", "Transport: RTP/AVP/TCP;unicast;interleaved=0-1"])
        if method == "PLAY":
            self.send(cseq, extra=["Session: 1001", "Range: npt=0.000-"])
            threading.Thread(target=self.play, daemon=True).start()
            return None
        if method == "TEARDOWN":
            self.alive = False
        return self.send(cseq, extra=["Session: 1001"])

    def choose(self, url: str) -> bool:
        m = re.search(r"channel=(\d+)", url)
        n = int(m.group(1)) if m else 0
        if not 1 <= n <= len(self.r.channels) or not self.r.channels[n - 1].online:
            return False
        self.channel = self.r.channels[n - 1]
        self.film = self.channel.sub if "subtype=1" in url else self.channel.main
        if "/cam/playback" in url:
            a, b = (dt.datetime.strptime(re.search(rf"{k}=([\d_]+)", url).group(1), "%Y_%m_%d_%H_%M_%S").timestamp() - self.r.clock_offset_s for k in ("starttime", "endtime"))  # type: ignore[union-attr]
            self.span = (a, b)
        return True

    def play(self) -> None:
        film, channel = self.film, self.channel
        assert film and channel
        seq, ssrc, began, sent = 0, secrets.token_bytes(4), time.time(), 0
        if self.span:
            source = iter(self.r.recording(film, *self.span))
            pace = film.fps * 8  # recorders send old video faster than real time
        else:
            at = self.r.position(film, began)
            key = max([k for k in film.keys if k <= at], default=film.keys[-1])
            source = (film.pictures[i % len(film.pictures)] for i in iter(iter(range(key, 1 << 60)).__next__, None))
            pace = film.fps * self.r.speed
            began -= (at - key) / pace  # what lies between the key picture and now is sent at once
        try:
            for picture in source:
                if not self.alive or not channel.online:
                    break
                stamp = int(sent * 90000 / film.fps) & 0xFFFFFFFF
                units = [film.sps, film.pps, *picture] if any(n[0] & 31 == 5 for n in picture) else picture
                packets = bytearray()
                for u, nal in enumerate(units):
                    for part, last in _split(nal):
                        marker = 0x80 if last and u == len(units) - 1 else 0
                        rtp = bytes([0x80, 96 | marker]) + (seq & 0xFFFF).to_bytes(2, "big") + stamp.to_bytes(4, "big") + ssrc + part
                        packets += b"$\0" + len(rtp).to_bytes(2, "big") + rtp
                        seq += 1
                with self.lock:
                    self.h.wfile.write(packets)
                sent += 1
                wait = began + sent / pace - time.time()
                if wait > 0:
                    time.sleep(wait)
        except OSError:
            pass
        self.alive = False
        try:
            self.h.request.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def _split(nal: bytes, size: int = 1380) -> list[tuple[bytes, bool]]:
    """One NAL unit as RTP payloads: whole when small, else in FU-A pieces (RFC 6184)."""
    if len(nal) <= size:
        return [(nal, True)]
    head, body = nal[0], nal[1:]
    out = []
    for i in range(0, len(body), size):
        first, last = i == 0, i + size >= len(body)
        out.append((bytes([head & 0xE0 | 28, first << 7 | last << 6 | head & 31]) + body[i : i + size], last))
    return out
