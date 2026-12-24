"""Settings of this computer. Secrets live in one file that only the service can read, never in the database."""

from __future__ import annotations

import os
import shutil
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="WI_", env_file=os.environ.get("WI_ENV_FILE", "wi.env"), extra="ignore")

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

    # The recorder. One read-only user made for this system on the NVR.
    nvr_user: str = ""
    nvr_password: SecretStr = SecretStr("")
    nvr_http_port: int = 80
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

    def ring_room(self) -> float:
        """Bytes the short recordings of all cameras may take together."""
        whole = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") if self.memory else shutil.disk_usage(self.data).total
        return self.ring_share * whole

    def with_login(self, url: str) -> str:
        """Adds the recorder's user and password to an address from the database."""
        parts = urlsplit(url)
        if parts.scheme != "rtsp" or "@" in parts.netloc or not self.nvr_user:
            return url
        login = f"{quote(self.nvr_user, safe='')}:{quote(self.nvr_password.get_secret_value(), safe='')}"
        return urlunsplit(parts._replace(netloc=f"{login}@{parts.netloc}"))


@lru_cache
def settings() -> Settings:
    return Settings()


def hide_login(text: str) -> str:
    """For logs and error messages: an RTSP address without its password."""
    import re

    return re.sub(r"(rtsp://)[^@/\s]*@", r"\1***@", text)
