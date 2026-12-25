"""What people read when something is not possible: short sentences, and the Urdu that exists is really Urdu."""

from __future__ import annotations

import re
from pathlib import Path

from wi.core.errors import URDU, in_language

ROOT = Path(__file__).parents[1] / "wi"


def test_every_message_is_a_sentence_for_people():
    said: set[str] = set()
    for f in (ROOT / "db" / "migrations").glob("*.sql"):
        text = f.read_text(encoding="utf-8")
        said |= {m.replace("''", "'") for m in re.findall(r"fail\('WI\d+',\s*'((?:[^']|'')*)'", text)}
        said |= {m for m in re.findall(r"message = '([^']*)'", text)}
    for f in (ROOT / "api").glob("*.py"):
        said |= set(re.findall(r"""(?:Problem|RuleError)\(\s*"WI\d+",\s*"([^"]*)\"""", f.read_text(encoding="utf-8")))
    said |= set(re.findall(r'raise ValueError\("([A-Z][^"]*\.)"\)', (ROOT / "vision" / "geometry.py").read_text(encoding="utf-8")))
    assert len(said) > 80
    assert not [m for m in said if not re.fullmatch(r"[A-Z][^{}_]{8,150}[.?!]", m)]
    assert in_language("Never translated.", "ur") == "Never translated.", "the app is English; Urdu is a bonus where it exists"
    assert not [m for m in URDU.values() if re.search("[a-z]", m)]
    assert in_language("Please sign in again.", "ur") != "Please sign in again." == in_language("Please sign in again.", "en")
