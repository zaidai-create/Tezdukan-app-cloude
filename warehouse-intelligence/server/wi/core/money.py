"""Money is whole paisa everywhere inside. Rupees appear only on screens, paper and messages."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation


def rupees(paisa: float | None) -> str:
    """Rs 1,250 — with paisa only when there are any."""
    if paisa is None:
        return "–"
    whole = round(paisa)
    sign, whole = ("-" if whole < 0 else ""), abs(whole)
    rest = f".{whole % 100:02d}" if whole % 100 else ""
    return f"{sign}Rs {whole // 100:,}{rest}"


def to_paisa(text: str | float | Decimal | None) -> int | None:
    """Reads an amount as people write it: `1,25,000`, `Rs. 450/-`, `1250.50`. None when it is not one."""
    if text is None:
        return None
    if isinstance(text, int | float):
        return round(Decimal(str(text)) * 100)
    cleaned = re.sub(r"(?i)\b(rs|pkr|rupees)\b\.?|/-|/=|\s|₨", "", str(text)).replace(",", "").rstrip("-=")
    if not re.fullmatch(r"-?\d+(\.\d+)?|-?\.\d+", cleaned):
        return None
    try:
        return round(Decimal(cleaned) * 100)
    except InvalidOperation:
        return None
