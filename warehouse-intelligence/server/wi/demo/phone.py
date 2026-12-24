"""A pretend phone: signs in and taps like a person, inside this program."""

from __future__ import annotations

from typing import Any

from ..api.base import COOKIE


class Refused(RuntimeError):
    pass


class Phone:
    def __init__(self, client: Any, token: str):
        self.client, self.token = client, token

    def _ask(self, method: str, path: str, body: Any = None) -> Any:
        r = self.client.request(method, path, json=body, headers={"X-From": "wi", "Cookie": f"{COOKIE}={self.token}"})
        if r.status_code >= 400:
            raise Refused(f"{method} {path} {body}: {r.status_code} {r.text[:400]}")
        return r.json()

    def get(self, path: str) -> Any:
        return self._ask("GET", path)

    def post(self, path: str, body: Any = None) -> Any:
        return self._ask("POST", path, body)

    def put(self, path: str, body: Any = None) -> Any:
        return self._ask("PUT", path, body)

    def do(self, action: str, /, **values: Any) -> Any:
        return self.post(f"/api/do/{action}", values)
