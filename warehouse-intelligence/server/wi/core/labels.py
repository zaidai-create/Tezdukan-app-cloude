"""Printed labels: cartons, badges and place signs.

Every carton label carries the same number three times: as an AprilTag for the cameras, as a QR code
for phones, and in large digits for people."""

from __future__ import annotations

import ctypes
import io
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np

CARTON, BADGE = "tagStandard41h12", "tag36h11"


@lru_cache(maxsize=4)
def _family(family: str):
    """The code table inside the library that also reads the tags."""
    import pupil_apriltags
    from pupil_apriltags.bindings import _ApriltagFamily

    folder = Path(pupil_apriltags.__file__).parent
    library = ctypes.CDLL(str(next(p for p in folder.glob("lib*/*apriltag*") if p.is_file())))
    create = getattr(library, f"{family}_create")
    create.restype = ctypes.POINTER(_ApriltagFamily)
    return create().contents


@lru_cache(maxsize=4096)
def tag_modules(family: str, number: int) -> np.ndarray:
    """The tag as small squares: 0 black, 1 white. The library's own drawing function is not used:
    it draws tag36h11 with a wrong border."""
    f = _family(family)
    if not 0 <= number < f.ncodes:
        raise ValueError(f"{family} has no tag {number}")
    total, inner = f.total_width, f.width_at_border
    start = (total - inner) // 2
    picture = np.zeros((total, total), np.uint8)
    # The white ring lies just outside the black square, or, in the newer families, is its inner edge.
    a, b = (start, start + inner - 1) if f.reversed_border else (start - 1, start + inner)
    picture[a, a : b + 1] = picture[b, a : b + 1] = picture[a : b + 1, a] = picture[a : b + 1, b] = 1
    code = f.codes[number]
    signed = lambda v: v - (1 << 32) if v >> 31 else v  # noqa: E731
    for i in range(f.nbits):
        if code >> (f.nbits - i - 1) & 1:
            picture[signed(f.bit_y[i]) + start, signed(f.bit_x[i]) + start] = 1
    return picture


def tag_picture(family: str, number: int, side: int, quiet: int = 1) -> np.ndarray:
    """Grey picture of about `side` pixels with a white edge, for screens and tests."""
    m = np.pad(tag_modules(family, number), quiet, constant_values=1)
    k = max(1, side // m.shape[0])
    return np.kron(m, np.ones((k, k), np.uint8)) * 255


@dataclass(frozen=True)
class Sheet:
    """Paper sizes in millimetres. `a4_8` fits common 99.1 × 67.7 mm sticker sheets, 8 on a page."""

    page: tuple[float, float]
    label: tuple[float, float]
    across: int
    down: int
    left: float
    top: float
    gap_x: float = 0.0
    gap_y: float = 0.0


SHEETS = {
    "a4_8": Sheet((210, 297), (99.1, 67.7), 2, 4, 4.65, 13.1, 2.5),
    "a4_4": Sheet((210, 297), (99.1, 139), 2, 2, 4.65, 9.5, 2.5),
    "roll_100x75": Sheet((100, 75), (100, 75), 1, 1, 0, 0),
    "roll_100x100": Sheet((100, 100), (100, 100), 1, 1, 0, 0),
}
MM = 72 / 25.4


def carton_labels(labels: Sequence[tuple[str, int | None]], site: str, sheet: str = "a4_8") -> bytes:
    """PDF with one label for each (code, tag number)."""
    s = SHEETS[sheet]

    def draw(c, x, y, w, h, item):
        code, tag = item
        pad = 4.0
        if tag is None:  # more cartons than the camera can tell apart: phone and people only
            size = min(w * 0.45, h - 2 * pad - 14)
            _qr(c, code, x + pad, y + h - pad - size, size)
        else:
            size = min(w * 0.62, h - 2 * pad - (6 if h < 90 else 22))
            _tag(c, CARTON, tag, x + pad, y + h - pad - size, size)
            small = min(w - size - 3 * pad, 30.0)
            _qr(c, code, x + w - pad - small, y + h - pad - small, small)
        kind, number, check = code.split("-")
        c.setFillGray(0)
        room = w - 2 * pad - (size if h < 90 else 0) - (pad if h < 90 else 0)
        big = _fit(c, f"{number}-{check}", room, 22 if h < 90 else 40)
        c.setFont("Helvetica-Bold", big)
        c.drawRightString((x + w - pad) * MM, (y + pad + 7) * MM, f"{number}-{check}")
        c.setFont("Helvetica", 7.5)
        c.drawRightString((x + w - pad) * MM, (y + pad + 2.2) * MM, f"{kind} · {site}"[:46])

    return _pages(s, labels, draw)


def badges(people: Iterable[tuple[str, int]], site: str) -> bytes:
    """Badges for chest or back, 90 × 130 mm: a person walks in front of the camera with it."""
    s = Sheet((210, 297), (90, 130), 2, 2, 12, 15, 6, 7)

    def draw(c, x, y, w, h, item):
        name, tag = item
        c.setStrokeGray(0.6)
        c.rect(x * MM, y * MM, w * MM, h * MM)
        _tag(c, BADGE, tag, x + 5, y + h - 5 - 80, 80)
        c.setFillGray(0)
        c.setFont("Helvetica-Bold", _fit(c, name, w - 12, 26))
        c.drawCentredString((x + w / 2) * MM, (y + 22) * MM, name)
        c.setFont("Helvetica", 9)
        c.drawCentredString((x + w / 2) * MM, (y + 10) * MM, f"{site} · {tag}")

    return _pages(s, list(people), draw)


def place_signs(places: Iterable[tuple[str, int]], site: str) -> bytes:
    """One A5 sign per place: the tag for cameras, the QR code to scan when goods are put down."""
    s = Sheet((210, 297), (190, 133), 1, 2, 10, 12, 0, 7)

    def draw(c, x, y, w, h, item):
        name, tag = item
        c.setStrokeGray(0.6)
        c.rect(x * MM, y * MM, w * MM, h * MM)
        _tag(c, BADGE, tag, x + 8, y + 14, 105)
        _qr(c, f"P-{tag}", x + w - 8 - 58, y + 14, 58)
        c.setFillGray(0)
        c.setFont("Helvetica-Bold", _fit(c, name, 66, 40))
        c.drawRightString((x + w - 8) * MM, (y + h - 28) * MM, name)
        c.setFont("Helvetica", 10)
        c.drawRightString((x + w - 8) * MM, (y + h - 40) * MM, f"{site} · P-{tag}")

    return _pages(s, list(places), draw)


def _pages(s: Sheet, items, draw) -> bytes:
    from reportlab.pdfgen.canvas import Canvas

    out = io.BytesIO()
    c = Canvas(out, pagesize=(s.page[0] * MM, s.page[1] * MM))
    each = s.across * s.down
    for i, item in enumerate(items):
        if i and i % each == 0:
            c.showPage()
        column, row = i % each % s.across, i % each // s.across
        x = s.left + column * (s.label[0] + s.gap_x)
        y = s.page[1] - s.top - (row + 1) * s.label[1] - row * s.gap_y
        draw(c, x, y, *s.label, item)
    c.save()
    return out.getvalue()


def _tag(c, family: str, number: int, x: float, y: float, side: float) -> None:
    m = tag_modules(family, number)
    n = m.shape[0]
    cell = side / (n + 2)  # one white square all around
    c.setFillGray(1)
    c.rect(x * MM, y * MM, side * MM, side * MM, stroke=0, fill=1)
    c.setFillGray(0)
    for row in range(n):
        start = None
        for column in range(n + 1):
            black = column < n and m[row, column] == 0
            if black and start is None:
                start = column
            elif not black and start is not None:
                c.rect((x + (start + 1) * cell) * MM, (y + side - (row + 2) * cell) * MM, (column - start) * cell * MM + 0.05, cell * MM + 0.05, stroke=0, fill=1)
                start = None


def _qr(c, text: str, x: float, y: float, side: float) -> None:
    from reportlab.graphics import renderPDF
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing

    code = QrCodeWidget(text, barLevel="M", barBorder=2)
    a, b, w, h = code.getBounds()
    d = Drawing(side * MM, side * MM, transform=[side * MM / (w - a), 0, 0, side * MM / (h - b), 0, 0])
    d.add(code)
    renderPDF.draw(d, c, x * MM, y * MM)


def _fit(c, text: str, room: float, largest: float) -> float:
    size = largest
    while size > 7 and c.stringWidth(text, "Helvetica-Bold", size) > room * MM:
        size -= 0.5
    return size
