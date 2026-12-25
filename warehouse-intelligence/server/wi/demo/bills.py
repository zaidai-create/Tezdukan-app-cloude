"""Sample supplier bills in the shapes Pakistani wholesalers use, as PDF or as a phone photo.
Every name and number is invented. Used by the demo and to measure how well bills are read."""

from __future__ import annotations

import datetime as dt
import io
import random
from dataclasses import dataclass

import cv2
import numpy as np


@dataclass
class Line:
    name: str
    cartons: int
    pack: int
    loose: int
    rate: float  # rupees for one piece
    discount: float = 0.0  # percent

    @property
    def pieces(self) -> int:
        return self.cartons * self.pack + self.loose

    @property
    def amount(self) -> float:
        return round(self.pieces * self.rate * (1 - self.discount / 100), 2)


@dataclass
class Bill:
    supplier: str
    number: str
    date: dt.date
    lines: list[Line]
    shape: str = "a"
    tax: float = 0.0  # percent
    discount: float = 0.0  # rupees, at the bottom
    previous: float = 0.0  # old balance, printed under the total on many bills
    phone: str = "0300-1234567"
    address: str = "Shop 14, Main Bazaar, Karachi"
    mistake: float = 0.0  # rupees by which the total on the paper is wrong

    @property
    def subtotal(self) -> float:
        return round(sum(x.amount for x in self.lines), 2)

    @property
    def tax_amount(self) -> float:
        return round((self.subtotal - self.discount) * self.tax / 100, 2)

    @property
    def total(self) -> float:
        return round(self.subtotal - self.discount + self.tax_amount + self.mistake, 2)


GOODS = [
    ("Rose Beauty Soap 100g", 48, 62.0), ("Lemon Dish Wash Bar 200g", 36, 48.5), ("Black Tea Classic 190g", 24, 385.0), ("Herbal Shampoo 185ml", 12, 312.0),
    ("Mint Toothpaste 75g", 72, 96.0), ("Washing Powder 1kg", 12, 410.0), ("Tomato Ketchup 800g", 12, 345.0), ("Baby Diapers Medium 40s", 6, 1190.0),
    ("Cream Biscuits Family Pack", 24, 85.0), ("Cooking Oil Pouch 1L", 12, 545.0), ("Instant Noodles Chicken 65g", 60, 47.5), ("Mango Juice 200ml", 27, 52.0),
    ("Dates Premium 500g", 20, 260.0), ("Tissue Box 150s", 48, 128.0), ("Mosquito Coil 10s", 60, 75.0), ("Hair Oil Almond 100ml", 48, 165.0),
]
SUPPLIERS = ["Noor Distribution Co", "Sample Traders Karachi", "Rehmat Enterprises", "Blue River Wholesale", "City Star Distributors"]


def make(seed: int, shape: str | None = None) -> Bill:
    dice = random.Random(seed)
    shape = shape or dice.choice("abcde")
    lines = [Line(n, dice.randint(1, 40), pack, dice.choice([0, 0, 0, dice.randint(1, 11)]) if shape in "ad" else 0, rate, dice.choice([0, 0, 2, 5]) if shape == "b" else 0)
             for n, pack, rate in dice.sample(GOODS, dice.randint(2, 9))]
    date = dt.date(2026, 1, 1) + dt.timedelta(days=dice.randint(0, 350))
    number = {"a": f"INV-{dice.randint(1000, 99999)}", "b": f"SI/26/{dice.randint(100, 9999)}", "c": str(dice.randint(100, 9999)), "d": f"NDC{dice.randint(10000, 99999)}", "e": f"{dice.randint(1, 999):04d}"}[shape]
    return Bill(dice.choice(SUPPLIERS), number, date, lines, shape, tax=18.0 if shape == "b" else 0.0, discount=float(dice.choice([0, 0, 250, 500])) if shape in "ad" else 0.0,
                previous=float(dice.choice([0, 12500, 48210])) if shape in "ce" else 0.0)


def lakh(n: float) -> str:
    """1,25,000: the way many bills group digits."""
    whole, rest = divmod(round(n * 100), 100)
    s = str(whole)
    head, tail = s[:-3], s[-3:]
    while len(head) > 2:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    out = f"{head},{tail}" if head else tail
    return out + (f".{rest:02d}" if rest else "")


# shape: title, column headings with share of the width and alignment, date format, amount format
SHAPES = {
    "a": ("SALES INVOICE", [("Sr", 5, "l"), ("Description", 37, "l"), ("Packing", 10, "r"), ("Ctn", 8, "r"), ("Pcs", 8, "r"), ("Rate", 13, "r"), ("Amount", 19, "r")], "%d/%m/%Y", "{:,.2f}"),
    "b": ("Sales Tax Invoice", [("Item Name", 36, "l"), ("Qty", 10, "r"), ("Unit Price", 15, "r"), ("Disc %", 10, "r"), ("Net Amount", 19, "r")], "%d-%b-%Y", "{:,.2f}"),
    "c": ("CASH MEMO", [("Particulars", 44, "l"), ("Qty (Ctn)", 14, "r"), ("Rate / Ctn", 18, "r"), ("Total", 22, "r")], "%d-%m-%y", "lakh/-"),
    "d": ("INVOICE", [("Code", 9, "l"), ("Product Name", 33, "l"), ("Pack Size", 10, "r"), ("Cartons", 10, "r"), ("Total Pcs", 11, "r"), ("T.P.", 10, "r"), ("Value (Rs.)", 17, "r")], "%d.%m.%Y", "{:,.0f}"),
    "e": ("BILL", [("Item", 46, "l"), ("Cartons", 14, "r"), ("Pcs/Ctn", 12, "r"), ("Price", 12, "r"), ("Amount", 16, "r")], "%d %B %Y", "lakh"),
}


def _amount(value: float, style: str) -> str:
    return lakh(value) + "/-" if style == "lakh/-" else lakh(value) if style == "lakh" else style.format(value)


def _rate(value: float) -> str:
    return f"{value:,.2f}" if value % 1 else f"{value:,.0f}"


def cells(bill: Bill, i: int) -> list[str]:
    x, money = bill.lines[i], SHAPES[bill.shape][3]
    amount = _amount(x.amount, money)
    match bill.shape:
        case "a":
            return [str(i + 1), x.name, f"1x{x.pack}", str(x.cartons), str(x.loose), _rate(x.rate), amount]
        case "b":
            return [f"{x.name} ({x.pack} Pcs)", f"{x.cartons} Ctn", _rate(x.rate * x.pack), f"{x.discount:g}", amount]
        case "c":
            return [f"{x.name} x {x.pack}", str(x.cartons), _rate(x.rate * x.pack), amount]
        case "d":
            return [f"P{100 + sum(map(ord, x.name)) % 900}", x.name, str(x.pack), str(x.cartons) + (f"+{x.loose}" if x.loose else ""), f"{x.pieces:,}", _rate(x.rate), amount]
        case _:
            return [x.name, str(x.cartons), str(x.pack), _rate(x.rate), amount]


def pdf(bill: Bill, text_layer: bool = True) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen.canvas import Canvas

    title, columns, date_style, money = SHAPES[bill.shape]
    out = io.BytesIO()
    c = Canvas(out, pagesize=A4)
    w, h = A4
    left, right = 42, w - 42
    y = h - 60
    c.setFont("Helvetica-Bold", 20)
    c.drawString(left, y, bill.supplier)
    c.setFont("Helvetica", 9)
    c.drawString(left, y - 14, f"{bill.address}   Ph: {bill.phone}")
    c.setFont("Helvetica-Bold", 14)
    c.drawRightString(right, y, title)
    y -= 48
    c.setFont("Helvetica", 10)
    label = {"a": "Invoice No:", "b": "Invoice #", "c": "No.", "d": "Inv. No.", "e": "Bill No"}[bill.shape]
    c.drawString(left, y, f"{label} {bill.number}")
    c.drawRightString(right, y, f"Date: {bill.date.strftime(date_style)}")
    c.drawString(left, y - 15, "M/s: Bismillah General Store")
    y -= 42
    total_width = sum(share for _, share, _ in columns)
    edges = [left]
    for _, share, _ in columns:
        edges.append(edges[-1] + (right - left) * share / total_width)
    ruled = bill.shape in "abd"

    def row(values: list[str], y: float, bold: bool = False) -> None:
        c.setFont("Helvetica-Bold" if bold else "Helvetica", 9.5)
        for value, (_, _, side), a, b in zip(values, columns, edges[:-1], edges[1:], strict=True):
            if side == "r":
                c.drawRightString(b - 4, y, value)
            else:
                c.drawString(a + 4, y, value)
        if ruled:
            c.setLineWidth(0.5)
            c.rect(left, y - 6, right - left, 18)
            for e in edges[1:-1]:
                c.line(e, y - 6, e, y + 12)

    row([name for name, _, _ in columns], y, bold=True)
    if not ruled:
        c.line(left, y - 5, right, y - 5)
    for i in range(len(bill.lines)):
        y -= 18
        row(cells(bill, i), y)
    y -= 30
    below: list[tuple[str, str]] = []
    if bill.tax or bill.discount:
        below.append(("Sub Total", _amount(bill.subtotal, money)))
    if bill.discount:
        below.append(("Less Discount", _amount(bill.discount, money)))
    if bill.tax:
        below.append((f"GST {bill.tax:g}%", _amount(bill.tax_amount, money)))
    below.append(({"a": "Grand Total", "b": "Total Payable", "c": "TOTAL", "d": "Net Amount", "e": "Total"}[bill.shape], _amount(bill.total, money)))
    if bill.previous:
        below += [("Previous Balance", _amount(bill.previous, money)), ("Net Balance", _amount(bill.previous + bill.total, money))]
    for name, value in below:
        c.setFont("Helvetica-Bold" if "otal" in name or "OTAL" in name else "Helvetica", 10.5)
        c.drawRightString(right - 110, y, name)
        c.drawRightString(right - 4, y, value)
        y -= 17
    c.setFont("Helvetica", 8)
    c.drawString(left, 60, "Goods once sold will not be taken back.   Signature: ____________")
    c.save()
    data = out.getvalue()
    return data if text_layer else _picture_pdf(data)


def page(data: bytes, dpi: int = 170) -> np.ndarray:
    import pypdfium2

    return cv2.cvtColor(np.array(pypdfium2.PdfDocument(data)[0].render(scale=dpi / 72).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR)


def _picture_pdf(data: bytes) -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.fromarray(cv2.cvtColor(page(data, 200), cv2.COLOR_BGR2RGB)).save(out, "PDF", resolution=200)
    return out.getvalue()


def photo(bill: Bill, seed: int = 0, hard: float = 0.5) -> bytes:
    """The bill as somebody photographs it on a counter and sends it by WhatsApp: tilted, with a
    shadow, a little out of focus, 1600 pixels on the long side, compressed. `hard` runs from 0 to 1."""
    dice = np.random.default_rng(seed)
    paper = page(pdf(bill), 170)
    h, w = paper.shape[:2]
    used = int(np.flatnonzero((paper < 128).any((1, 2)))[-1]) + 40
    paper = paper[: min(h, max(used, h * 2 // 3))]
    h, w = paper.shape[:2]
    pad = int(0.09 * w)
    H, W = h + 2 * pad, w + 2 * pad
    table = np.full((H, W, 3), dice.integers(60, 130, 3), np.uint8)
    table = np.clip(table + cv2.GaussianBlur(dice.normal(0, 22, (H, W, 1)).astype("f4"), (0, 0), 3)[..., None] * 2, 0, 255).astype(np.uint8)
    corners = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    turn = np.deg2rad(dice.uniform(-5, 5) * hard)
    middle = np.float32([w / 2, h / 2])
    spin = np.float32([[np.cos(turn), -np.sin(turn)], [np.sin(turn), np.cos(turn)]])
    target = (corners - middle) @ spin.T + middle + pad + dice.uniform(-0.05, 0.05, (4, 2)).astype("f4") * w * hard
    m = cv2.getPerspectiveTransform(corners, target.astype("f4"))
    shot = cv2.warpPerspective(paper, m, (W, H), dst=table, borderMode=cv2.BORDER_TRANSPARENT, flags=cv2.INTER_AREA)
    ys, xs = np.mgrid[0:H, 0:W].astype("f4")
    angle = dice.uniform(0, 6.28)
    light = 1 - 0.45 * hard * np.clip((np.cos(angle) * xs / W + np.sin(angle) * ys / H + 1) / 2, 0, 1)
    shot = np.clip(shot * light[..., None] * np.float32([dice.uniform(0.86, 1.0), 0.98, 1.0]), 0, 255).astype(np.uint8)
    k = 1600 / max(H, W)
    shot = cv2.resize(shot, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA)
    shot = cv2.GaussianBlur(shot, (0, 0), 0.3 + 0.9 * hard)
    shot = np.clip(shot + dice.normal(0, 6 * hard, shot.shape), 0, 255).astype(np.uint8)
    return cv2.imencode(".jpg", shot, [cv2.IMWRITE_JPEG_QUALITY, int(88 - 35 * hard)])[1].tobytes()
