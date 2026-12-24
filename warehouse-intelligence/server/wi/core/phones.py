"""Phone numbers: +923001234567 inside, 0300 1234567 on the screen."""

from __future__ import annotations

import re

EASTERN = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def e164(text: str | None, country: str = "92") -> str | None:
    """Reads a number as people write it. None when it cannot be one."""
    if not text:
        return None
    t = text.translate(EASTERN).strip()
    digits = re.sub(r"\D", "", t)
    if t.startswith("+"):
        full = digits
    elif digits.startswith("00"):
        full = digits[2:]
    elif digits.startswith("0"):
        full = country + digits[1:]
    elif digits.startswith(country) and len(digits) >= 12:
        full = digits
    elif len(digits) == 10 and digits.startswith("3"):
        full = country + digits
    else:
        return None
    return f"+{full}" if re.fullmatch(r"[1-9]\d{7,14}", full) else None


def shown(phone: str | None) -> str:
    if not phone:
        return ""
    if re.fullmatch(r"\+923\d{9}", phone):
        return f"0{phone[3:6]} {phone[6:]}"
    return phone
