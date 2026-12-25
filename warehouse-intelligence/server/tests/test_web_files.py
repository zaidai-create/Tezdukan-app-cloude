"""The built screens lie in the repository, so that a warehouse computer needs no Node. They must fit their sources."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web"


def test_the_built_screens_are_made_from_these_sources():
    files = [f for part in ("src", "public") for f in (WEB / part).rglob("*") if f.is_file()] + [WEB / "index.html", WEB / "package.json"]
    digest = hashlib.sha256()
    for f in sorted(files, key=str):
        digest.update(str(f.relative_to(WEB)).encode() + b"\0" + f.read_bytes() + b"\0")
    assert (WEB / "dist/made-from.txt").read_text().strip() == digest.hexdigest(), "run `npm run build` in web/"


def test_every_file_the_app_keeps_for_offline_is_there():
    named = re.findall(r'"(/assets/[^"]+)"', (WEB / "dist/sw.js").read_text())
    assert len(named) > 3 and all((WEB / "dist" / n[1:]).is_file() for n in named)


def test_the_app_has_a_page_for_every_link_the_server_gives():
    """Notices, answers and pushed messages carry links like /out/<id>. None may end at "This page does not exist"."""
    pages = set(re.findall(r'case "(\w+)":', (WEB / "src/app.tsx").read_text()))
    server = Path(__file__).resolve().parents[1] / "wi"
    links = {m for f in server.rglob("*.py") if "api" not in f.relative_to(server).parts[:1] for m in re.findall(r'f?"/([a-z]+)(?:[/?#"])', f.read_text())}
    links -= {"api", "assets", "dev", "proc", "sys", "tmp", "var", "etc", "usr", "bin", "sbin", "opt", "cam", "health", "cgi", "postgres"}
    assert {"out", "in", "check", "bills", "count", "stock"} <= links
    assert links <= pages, sorted(links - pages)
