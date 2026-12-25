"""Uses a running `wi start` from outside, the way a browser and a phone do. Knows nothing of the inside.

    python tests/visitor.py http://127.0.0.1:8080 [film.mp4]

Sets the warehouse up if nobody has, makes this "phone" a camera, plays a film into it and waits for what
the system says about it. The GitHub check runs this on Windows, Mac and Linux."""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import httpx

PIN = "482913"
FILM = Path(__file__).parents[1] / "wi" / "demo" / "films" / "out-1.mp4"


class Visitor:
    def __init__(self, address: str):
        self.web = httpx.Client(base_url=address, headers={"X-From": "wi"}, timeout=30, verify=False, trust_env=False)  # its own lock: nobody vouches for it

    def ask(self, method: str, path: str, **more: Any) -> Any:
        r = self.web.request(method, path, **more)
        if r.status_code >= 400:
            raise RuntimeError(f"{method} {path}: {r.status_code} {r.text[:300]}")
        return r.json()

    def come_in(self) -> None:
        door = self.ask("GET", "/api/door")
        if not door["ready"]:
            self.ask("POST", "/api/setup", json={"site": "Trial godown", "name": "Owner", "pin": PIN, "code": os.environ.get("WI_CODE", "")})
        else:
            self.ask("POST", "/api/sign-in", json={"person": door["people"][0]["id"], "pin": PIN})

    def camera(self, name: str = "This computer") -> tuple[str, str]:
        """The camera with this name, now held by us."""
        old = next((c for c in self.ask("GET", "/api/cameras") if c["name"] == name), None)
        if old:
            return old["id"], self.ask("POST", f"/api/camera/{old['id']}/key")["key"]
        made = self.ask("POST", "/api/camera/device", json={"name": name})
        return made["camera"]["id"], made["key"]

    def play(self, camera: str, key: str, film: Path, stop: threading.Event, fps: float = 8) -> list[float]:
        """Sends the film once, in its own speed. Returns how long each answer took."""
        video, took = cv2.VideoCapture(str(film)), []
        rate, began, n = video.get(cv2.CAP_PROP_FPS) or 10, time.time(), 0
        while not stop.is_set() and video.grab():
            n += 1
            if int(n * fps / rate) == int((n - 1) * fps / rate):
                continue
            _, picture = video.retrieve()
            time.sleep(max(0.0, began + n / rate - time.time()))
            t = time.perf_counter()
            self.ask("POST", f"/api/eye/{camera}", content=cv2.imencode(".jpg", picture, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes(), headers={"X-Key": key, "Content-Type": "image/jpeg"})
            took.append(time.perf_counter() - t)
        return took

    def movements(self) -> list[dict[str, Any]]:
        return self.ask("GET", "/api/movements")


def visit(address: str, film: Path = FILM, patience: float = 90) -> dict[str, Any]:
    v = Visitor(address)
    v.come_in()
    camera, key = v.camera()
    before, stop = {m["id"] for m in v.movements()}, threading.Event()
    out: dict[str, Any] = {"answers": [], "played": 0}
    began = time.time()

    def send() -> None:
        while not stop.is_set():
            out["started"] = time.time()
            out["answers"] += v.play(camera, key, film, stop)
            out["played"] += 1
            stop.wait(3)

    sender = threading.Thread(target=send, daemon=True)
    sender.start()
    try:
        while time.time() - began < patience:
            if new := [m for m in v.movements() if m["id"] not in before]:
                out["movement"], out["after"] = new[0], time.time() - began
                return out
            time.sleep(0.25)
        raise RuntimeError(f"Nothing was seen within {patience:.0f} seconds. The camera says: {v.ask('GET', '/api/cameras')}")
    finally:
        stop.set()
        sender.join(10)


if __name__ == "__main__":
    got = visit(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else FILM)
    m = got["movement"]
    print(json.dumps({"seen": m["text"], "direction": m["direction"], "score": m["score"], "seconds until reported": round(got["after"], 1), "film played": got["played"], "answers": len(got["answers"]),
                      "slowest answer ms": round(1000 * max(got["answers"])), "usual answer ms": round(1000 * sorted(got["answers"])[len(got["answers"]) // 2])}, indent=1))
