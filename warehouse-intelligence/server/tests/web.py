"""Talks to the web server the way a phone does."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from wi.api import create_app
from wi.api.base import COOKIE
from wi.config import Settings


class Phone:
    """One signed-in screen."""

    def __init__(self, client: TestClient, token: str | None):
        self.client, self.token = client, token

    def _head(self, more: dict[str, str] | None = None) -> dict[str, str]:
        return {"X-From": "wi", **({"Cookie": f"{COOKIE}={self.token}"} if self.token else {}), **(more or {})}

    def raw(self, method: str, path: str, headers: dict[str, str] | None = None, **more: Any) -> Any:
        return self.client.request(method, path, headers=self._head(headers), **more)

    def get(self, path: str, expect: int = 200, **more: Any) -> Any:
        return self._answer(self.raw("GET", path, **more), expect)

    def post(self, path: str, body: Any = None, expect: int = 200, **more: Any) -> Any:
        return self._answer(self.raw("POST", path, json=body, **more), expect)

    def put(self, path: str, body: Any = None, expect: int = 200, **more: Any) -> Any:
        return self._answer(self.raw("PUT", path, json=body, **more), expect)

    def delete(self, path: str, expect: int = 200) -> Any:
        return self._answer(self.raw("DELETE", path), expect)

    def do(self, action: str, /, expect: int = 200, headers: dict[str, str] | None = None, **values: Any) -> Any:
        return self.post(f"/api/do/{action}", values, expect, headers=headers)

    @staticmethod
    def _answer(r: Any, expect: int) -> Any:
        assert r.status_code == expect, (r.status_code, r.text[:600])
        body = r.json()
        return body["error"] if expect >= 400 else body


@contextmanager
def web(world: Any, folder: Path, **settings: Any) -> Iterator[Any]:
    """The whole server on the database of this test."""
    s = Settings(_env_file=None, **{"app_db": world.urls["wi_app"], "data": folder / "data", "web": folder / "web", **settings})
    app = create_app(s)
    with TestClient(app, base_url="http://192.168.1.5:8080", raise_server_exceptions=False) as client:
        client.s = s
        yield client
