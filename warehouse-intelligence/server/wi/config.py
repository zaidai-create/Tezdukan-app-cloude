"""Settings of this computer. Secrets live in one file that only the service can read, never in the database."""

from __future__ import annotations

import os
import shutil
import threading
from collections.abc import Mapping
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="WI_", env_file=os.environ.get("WI_ENV_FILE", "wi.env"), extra="ignore", env_ignore_empty=True)

    # Three doors to the same database: installing, the web server, and the camera/learning processes.
    admin_db: str = "postgresql://postgres@127.0.0.1/warehouse"
    app_db: str = "postgresql://wi_app@127.0.0.1/warehouse"
    worker_db: str = "postgresql://wi_worker@127.0.0.1/warehouse"

    data: Path = Path("/var/lib/warehouse-intelligence")
    models: Path = Path(__file__).parent / "models"
    web: Path = Path(__file__).parent.parent.parent / "web" / "dist"
    host: str = "127.0.0.1"
    port: int = 8080
    public_url: str = "http://127.0.0.1:8080"
    # A door of its own for phones in the same Wi-Fi, with a lock (https) that this computer made itself. No
    # browser lets a page without a lock use the phone's camera. 0 = off: then `public_url` should be https.
    safe_port: int = 0
    cert: Path | None = None
    # An ordinary computer that runs everything in one window (`wi start`), often to try the system out.
    laptop: bool = False
    # Only WhatsApp has to be reachable from the internet. It gets a port of its own on which nothing else
    # answers, so the rest of the system stays private even if somebody opens the wrong port. 0 = off.
    outside_port: int = 0
    # Needed once, to name the owner of a new warehouse. The installer makes one and shows it.
    setup_code: SecretStr = SecretStr("")
    demo: dict[str, str] = {}  # only set by `wi demo`: the PINs of the invented people, shown at the door

    # The recorder. One read-only user made for this system on the NVR.
    nvr_user: str = ""
    nvr_password: SecretStr = SecretStr("")
    nvr_http_port: int = 80
    # Cameras with a login of their own: {"192.168.1.20": ["user", "password"]}
    logins: dict[str, tuple[str, SecretStr]] = {}
    # Full-quality video of the last minutes, for cutting clips at once. It belongs in memory: seven cameras
    # write about 300 GB a day, which would wear out a small SSD within a year. The recorder keeps the long
    # recording. Without a recorder, leave `memory` empty and set as many minutes as the disk can take.
    memory: Path | None = None  # a folder in memory; the installer sets /dev/shm/warehouse-intelligence
    ring_minutes: float = 10.0
    ring_share: float = 0.2  # at most this part of the memory (or of the disk)
    clip_days: int = 120  # clips and pictures nobody marked "keep"
    ffmpeg: str = "ffmpeg"
    hwaccel: str = ""  # "vaapi" or "qsv" lets an Intel graphics unit decode the video

    # How the vision process uses this computer. `wi bench` measures and writes these.
    backend: str = "openvino"
    device: str = "CPU"
    threads: int = 2
    detectors: int = 1
    watch_fps: float = 5.0
    scan_minutes: float = 15.0  # how often each camera counts the cartons it can see

    # WhatsApp Cloud API (official). Empty means off.
    wa_phone_id: str = ""
    wa_token: SecretStr = SecretStr("")
    wa_app_secret: SecretStr = SecretStr("")
    wa_verify_token: SecretStr = SecretStr("")
    wa_monthly_free: int = 1000
    wa_api: str = "https://graph.facebook.com/v25.0"
    # Optional: an approved message template with one text field. Only with it (and at Meta's price) can alerts
    # and the daily summary reach somebody who has not written for 24 hours. Without it they wait.
    wa_template: str = ""
    wa_template_language: str = "en"

    # Optional cloud reader for bills the local reader cannot handle, and free-form questions.
    anthropic_api_key: SecretStr = SecretStr("")
    anthropic_base_url: str = ""
    cloud_model: str = "claude-opus-5-6"  # the most careful reader; `claude-haiku-5-5` costs about 40 times less
    cloud_monthly_limit: int = 300  # calls per month; the cost can never run away

    push_private_key: SecretStr = SecretStr("")
    push_public_key: str = ""
    push_contact: str = "mailto:owner@example.com"

    def folder(self, name: str) -> Path:
        path = self.data / name
        path.mkdir(parents=True, exist_ok=True)
        return path

    def quick(self, name: str) -> Path:
        """A folder for what changes every second and need not survive a restart."""
        path = (self.memory or self.data) / name
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
        return path

    def phone_address(self) -> str:
        """The address with a lock under which a phone in the same Wi-Fi reaches this computer, or nothing."""
        if self.safe_port and self.cert:
            from .vision.discover import own_addresses

            own = own_addresses()  # asked anew each time: a laptop moves from one Wi-Fi to the next
            return f"https://{own[0]}:{self.safe_port}" if own else ""
        return self.public_url if self.public_url.startswith("https://") else ""

    def compare_model(self) -> Path:
        """Folder of the large model that is fetched once: `wi start` keeps it with the records, so that a newer
        copy of the program does not need it again."""
        own = self.data / "embed"
        return own if (own / "model.onnx").exists() else self.models / "embed"

    def ring_room(self) -> float:
        """Bytes the short recordings of all cameras may take together."""
        from .core.files import memory_bytes

        return self.ring_share * (memory_bytes() if self.memory else shutil.disk_usage(self.data).total)

    def with_login(self, url: str) -> str:
        """Adds user and password to an address from the database: the camera's own, else the recorder's."""
        parts = urlsplit(url)
        # The recorder's login is only for the recorder's own language, never for some web address.
        user, password = self.logins.get(parts.hostname or "", (self.nvr_user, self.nvr_password) if parts.scheme == "rtsp" else ("", SecretStr("")))
        if parts.scheme not in ("rtsp", "http", "https") or "@" in parts.netloc or not user:
            return url
        login = f"{quote(user, safe='')}:{quote(password.get_secret_value(), safe='')}"
        return urlunsplit(parts._replace(netloc=f"{login}@{parts.netloc}"))


@lru_cache
def settings() -> Settings:
    return Settings()


def settings_file() -> Path:
    return Path(os.environ.get("WI_ENV_FILE", "wi.env"))


_writing = threading.Lock()


def remember(values: Mapping[str, str]) -> None:
    """Writes settings into the settings file. The other programs notice the changed file and start again."""
    if any(c in v for v in values.values() for c in "\n\r\0"):
        raise ValueError("a setting must be one line")
    path = settings_file()
    names = {f"WI_{k.upper()}" for k in values}
    with _writing:
        lines = [x for x in (path.read_text(encoding="utf-8").splitlines() if path.exists() else []) if x.split("=", 1)[0].strip() not in names]
        for k, v in values.items():
            safe = v.replace("\\", "\\\\").replace("'", "\\'")
            lines.append(f"WI_{k.upper()}='{safe}'")
        part = path.with_name(path.name + ".part")
        with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        from .core.files import swap

        swap(part, path)


def hide_login(text: str) -> str:
    """For logs and error messages: an address without its password."""
    import re

    return re.sub(r"((?:rtsp|https?)://)[^@/\s]*@", r"\1***@", text)
