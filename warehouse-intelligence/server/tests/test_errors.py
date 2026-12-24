"""Nobody who reads Urdu gets an English error."""

from __future__ import annotations

import re
from pathlib import Path

from wi.core.errors import URDU, in_language

ROOT = Path(__file__).parents[1] / "wi"


def test_every_message_has_its_urdu():
    said: set[str] = set()
    for f in (ROOT / "db" / "migrations").glob("*.sql"):
        text = f.read_text(encoding="utf-8")
        said |= {m.replace("''", "'") for m in re.findall(r"fail\('WI\d+',\s*'((?:[^']|'')*)'", text)}
        said |= {m for m in re.findall(r"message = '([^']*)'", text)}
    for f in (ROOT / "api").glob("*.py"):
        said |= set(re.findall(r"""(?:Problem|RuleError)\(\s*"WI\d+",\s*"([^"]*)\"""", f.read_text(encoding="utf-8")))
    said |= set(re.findall(r'raise ValueError\("([A-Z][^"]*\.)"\)', (ROOT / "vision" / "geometry.py").read_text(encoding="utf-8")))
    assert len(said) > 80
    assert not said - URDU.keys()
    assert not [m for m in URDU.values() if re.search("[a-z]", m)]
    assert in_language("Please sign in again.", "ur") != "Please sign in again." == in_language("Please sign in again.", "en")
