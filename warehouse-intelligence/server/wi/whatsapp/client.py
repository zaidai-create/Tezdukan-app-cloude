"""The few calls of the WhatsApp Cloud API that are needed. Official API only: unofficial ones get numbers banned."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Any

import httpx

from ..config import Settings
from ..db import Row

log = logging.getLogger("wi.whatsapp")

LONGEST_TEXT, LONGEST_CAPTION, LONGEST_BUTTON = 4096, 1024, 20
LARGEST_FILE = {"image": 5_000_000, "video": 16_000_000, "document": 100_000_000}


class Refused(Exception):
    """WhatsApp did not take it. `again` is true when it makes sense to try once more later."""

    def __init__(self, code: int, message: str, again: bool):
        super().__init__(f"{code}: {message}")
        self.code, self.again = code, again


class WhatsApp:
    def __init__(self, s: Settings, http: httpx.Client | None = None):
        self.s = s
        self.http = http or httpx.Client(timeout=30)

    @property
    def on(self) -> bool:
        return bool(self.s.wa_phone_id and self.s.wa_token.get_secret_value())

    def _call(self, method: str, url: str, **more: Any) -> httpx.Response:
        try:
            answer = self.http.request(method, url, headers={"Authorization": f"Bearer {self.s.wa_token.get_secret_value()}"}, **more)
        except httpx.HTTPError as e:
            raise Refused(0, type(e).__name__, True) from None
        if answer.is_success:
            return answer
        try:
            error = answer.json()["error"]
            code, message = int(error.get("code", 0)), str((error.get("error_data") or {}).get("details") or error.get("message", ""))
        except (ValueError, KeyError, TypeError, AttributeError):
            code, message = answer.status_code, answer.reason_phrase
        # 4, 80007, 130429, 131048, 131056: too fast. 1, 2, 131000, 131016 and 5xx: trouble on their side.
        raise Refused(code, message[:300], code in (1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056) or answer.status_code >= 500)

    def _send(self, phone: str, body: Row) -> str:
        answer = self._call("POST", f"{self.s.wa_api}/{self.s.wa_phone_id}/messages", json={"messaging_product": "whatsapp", "recipient_type": "individual", "to": phone.lstrip("+"), **body})
        return str(answer.json()["messages"][0]["id"])

    def text(self, phone: str, text: str) -> str:
        return self._send(phone, {"type": "text", "text": {"body": text[:LONGEST_TEXT], "preview_url": False}})

    def file(self, phone: str, kind: str, media: str, caption: str = "") -> str:
        return self._send(phone, {"type": kind, kind: {"id": media, **({"caption": caption[:LONGEST_CAPTION]} if caption else {})}})

    def buttons(self, phone: str, text: str, buttons: Sequence[tuple[str, str]], header: tuple[str, str] | None = None) -> str:
        """Up to three buttons under a text, with a picture or a clip on top."""
        body: Row = {"type": "button", "body": {"text": text[:LONGEST_CAPTION]},
                     "action": {"buttons": [{"type": "reply", "reply": {"id": key, "title": title[:LONGEST_BUTTON]}} for key, title in buttons[:3]]}}
        if header:
            body["header"] = {"type": header[0], header[0]: {"id": header[1]}}
        return self._send(phone, {"type": "interactive", "interactive": body})

    def template(self, phone: str, name: str, language: str, text: str) -> str:
        """The only thing that may be sent to somebody who has not written for a day. Meta charges for it."""
        line = " ".join(text.split())[:900]
        return self._send(phone, {"type": "template", "template": {"name": name, "language": {"code": language}, "components": [{"type": "body", "parameters": [{"type": "text", "text": line}]}]}})

    def seen(self, message: str) -> None:
        """Blue ticks and "typing…", so the person knows that an answer is coming."""
        self._call("POST", f"{self.s.wa_api}/{self.s.wa_phone_id}/messages", json={"messaging_product": "whatsapp", "status": "read", "message_id": message, "typing_indicator": {"type": "text"}})

    def upload(self, data: bytes, mime: str, name: str) -> str:
        answer = self._call("POST", f"{self.s.wa_api}/{self.s.wa_phone_id}/media", data={"messaging_product": "whatsapp", "type": mime}, files={"file": (name, data, mime)})
        return str(answer.json()["id"])

    def download(self, media: str) -> bytes:
        place = self._call("GET", f"{self.s.wa_api}/{media}").json()
        if int(place.get("file_size") or 0) > 25_000_000:
            raise Refused(413, "The file is larger than 25 MB", False)
        return self._call("GET", str(place["url"])).content
