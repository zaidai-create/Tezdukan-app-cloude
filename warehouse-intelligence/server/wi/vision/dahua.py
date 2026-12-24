"""Talks to a Dahua recorder (the box behind the DMSS app) on the local network, read-only."""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import httpx


@dataclass(frozen=True)
class Channel:
    number: int
    name: str


class Dahua:
    """Only reading commands are here. This system never changes a setting on the recorder."""

    def __init__(self, host: str, user: str, password: str, http_port: int = 80, rtsp_port: int = 554, timeout: float = 8.0):
        self.host, self.http_port, self.rtsp_port = host, http_port, rtsp_port
        self._http = httpx.Client(base_url=f"http://{host}:{http_port}", auth=httpx.DigestAuth(user, password), timeout=timeout)

    def close(self) -> None:
        self._http.close()

    def _text(self, path: str, **params: str | int) -> str:
        answer = self._http.get(path, params=params)
        answer.raise_for_status()
        return answer.text

    def about(self) -> dict[str, str]:
        text = self._text("/cgi-bin/magicBox.cgi", action="getSystemInfo")
        return dict(line.strip().split("=", 1) for line in text.splitlines() if "=" in line)

    def channels(self) -> list[Channel]:
        text = self._text("/cgi-bin/configManager.cgi", action="getConfig", name="ChannelTitle")
        found = re.findall(r"ChannelTitle\[(\d+)\]\.Name=(.*)", text)
        return [Channel(int(n) + 1, name.strip()) for n, name in found]

    def clock(self) -> dt.datetime:
        """The recorder's own local time, without a time zone: Dahua does not say which one it is."""
        text = self._text("/cgi-bin/global.cgi", action="getCurrentTime")
        y, mo, d, h, mi, s = map(int, re.findall(r"\d+", text.split("=", 1)[-1])[:6])
        return dt.datetime(y, mo, d, h, mi, s)

    def snapshot(self, channel: int) -> bytes:
        answer = self._http.get("/cgi-bin/snapshot.cgi", params={"channel": channel}, timeout=15)
        answer.raise_for_status()
        if not answer.content.startswith(b"\xff\xd8"):
            raise ValueError("The recorder did not send a picture.")
        return answer.content

    def live_url(self, channel: int, sub: bool) -> str:
        return f"rtsp://{self.host}:{self.rtsp_port}/cam/realmonitor?channel={channel}&subtype={int(sub)}"

    def playback_url(self, channel: int, start: dt.datetime, end: dt.datetime) -> str:
        return playback_url(self.host, self.rtsp_port, channel, start, end)

    def download(self, channel: int, start: dt.datetime, end: dt.datetime, to: Path) -> int:
        """A piece of the recording in Dahua's own format (.dav; ffmpeg reads it). Returns its size.
        Some newer firmware answers with nothing: the caller then falls back to RTSP playback."""
        params = {"action": "startLoad", "channel": channel, "startTime": f"{start:%Y-%m-%d %H:%M:%S}", "endTime": f"{end:%Y-%m-%d %H:%M:%S}"}
        size = 0
        with self._http.stream("GET", "/cgi-bin/loadfile.cgi", params=params, timeout=httpx.Timeout(10, read=60)) as answer:
            answer.raise_for_status()
            with to.open("wb") as out:
                for chunk in answer.iter_bytes(1 << 16):
                    out.write(chunk)
                    size += len(chunk)
        return size


def playback_url(host: str, port: int, channel: int, start: dt.datetime, end: dt.datetime) -> str:
    return f"rtsp://{host}:{port}/cam/playback?channel={channel}&starttime={start:%Y_%m_%d_%H_%M_%S}&endtime={end:%Y_%m_%d_%H_%M_%S}"


def place_in(url: str) -> tuple[str, int, int] | None:
    """(host, port, channel) of a Dahua live address, or None for another make."""
    m = re.match(r"rtsp://(?:[^@/]*@)?([^:/]+)(?::(\d+))?/cam/realmonitor\?(.*)", url)
    if not m:
        return None
    channel = re.search(r"channel=(\d+)", m.group(3))
    return m.group(1), int(m.group(2) or 554), int(channel.group(1)) if channel else 1


def addresses(host: str, rtsp_port: int, channels: int) -> Iterator[tuple[int, str, str]]:
    for n in range(1, channels + 1):
        base = f"rtsp://{host}:{rtsp_port}/cam/realmonitor?channel={n}&subtype="
        yield n, base + "0", base + "1"
