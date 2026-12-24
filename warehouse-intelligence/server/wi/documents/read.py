"""From a photo or PDF to words with their places on the page. Runs on the box; nothing is sent out.

PDFs made by billing programs carry their text, so they are read exactly. Photos go through OCR and
are straightened first: a page photographed at an angle has rows that lean, each a little differently."""

from __future__ import annotations

import io
import threading
from dataclasses import dataclass, replace
from typing import Any

import cv2
import numpy as np

LONGEST = 2400  # pixels; more only costs time
MAX_PAGES = 6


@dataclass(frozen=True)
class Word:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    score: float = 1.0
    line: int = 0  # words found together, before any table is known

    @property
    def y(self) -> float:
        return (self.y0 + self.y1) / 2

    @property
    def height(self) -> float:
        return self.y1 - self.y0


@dataclass
class Sheet:
    words: list[Word]
    width: float
    height: float
    reader: str  # text | ocr

    @property
    def text(self) -> str:
        lines: dict[int, list[Word]] = {}
        for w in self.words:
            lines.setdefault(w.line, []).append(w)
        rows = sorted(lines.values(), key=lambda ws: (round(ws[0].y / max(ws[0].height, 1)), ws[0].x0))
        return "\n".join(" ".join(w.text for w in ws) for ws in rows)

    @property
    def clarity(self) -> float:
        """How sure the reader was, 0 to 1, weighted by length."""
        total = sum(len(w.text) for w in self.words)
        return sum(w.score * len(w.text) for w in self.words) / total if total else 0.0


class NotReadable(Exception):
    """The file is broken, locked or not a picture or PDF."""


class Reader:
    """Holds the OCR models. They are loaded at the first photo and used by one thread at a time."""

    def __init__(self, threads: int = 2):
        self.threads = threads
        self._ocr: Any = None
        self._lock = threading.Lock()

    def read(self, data: bytes, mime: str) -> list[Sheet]:
        if mime == "application/pdf" or data[:5] == b"%PDF-":
            return self._pdf(data)
        return [self.picture(open_picture(data))]

    def _pdf(self, data: bytes) -> list[Sheet]:
        import pypdfium2

        try:
            pdf = pypdfium2.PdfDocument(data)
        except pypdfium2.PdfiumError as e:
            raise NotReadable("This PDF cannot be opened. It may be damaged or have a password.") from e
        try:
            sheets = []
            for page in list(pdf)[:MAX_PAGES]:
                sheet = _text_layer(page)
                if sum(len(w.text) for w in sheet.words) < 40:  # a scan inside a PDF
                    scale = min(200 / 72, LONGEST / max(page.get_size()))
                    sheet = self.picture(cv2.cvtColor(np.array(page.render(scale=scale).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR))
                sheets.append(sheet)
            return sheets
        finally:
            pdf.close()

    def picture(self, image: np.ndarray) -> Sheet:
        k = LONGEST / max(image.shape[:2])
        if k < 1:
            image = cv2.resize(image, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        elif max(image.shape[:2]) < 900:
            image = cv2.resize(image, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
        words, slopes = self._run(image)
        lying = sum(1 for w in words if w.height > 1.5 * (w.x1 - w.x0) and len(w.text) > 2)
        if len(words) > 5 and lying > len(words) / 2:
            turns = (cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE)
        elif len(words) > 5 and _sure(words) < 0.6:
            turns = (cv2.ROTATE_180,)
        else:
            turns = ()
        if turns:
            tries = [(*self._run(turned), turned) for turned in (cv2.rotate(image, t) for t in turns)]
            if len(turns) == 1:
                tries.append((words, slopes, image))
            words, slopes, image = max(tries, key=lambda t: _sure(t[0]) * sum(len(w.text) for w in t[0]))
        h, w = image.shape[:2]
        return Sheet(straighten(words, slopes), w, h, "ocr")

    def _run(self, image: np.ndarray) -> tuple[list[Word], list[tuple[float, float, float, float]]]:
        with self._lock:
            if self._ocr is None:
                from rapidocr import RapidOCR

                self._ocr = RapidOCR(params={"Global.log_level": "critical", "Global.use_cls": False, "EngineConfig.onnxruntime.intra_op_num_threads": self.threads})
            out = self._ocr(image, return_word_box=True)
        words: list[Word] = []
        slopes = []
        if out.boxes is None:
            return [], []
        for i, (box, text, score, parts) in enumerate(zip(out.boxes, out.txts, out.scores, out.word_results, strict=True)):
            q = np.asarray(box, float)
            length = q[1, 0] - q[0, 0]
            tall = (q[3, 1] - q[0, 1] + q[2, 1] - q[1, 1]) / 2
            if length > 4 * tall > 0:
                slope = ((q[1, 1] - q[0, 1]) + (q[2, 1] - q[3, 1])) / 2 / length
                slopes.append((float(q[:, 0].mean()), float(q[:, 1].mean()), float(slope), float(length)))
            # Rows are found by the middle of the words, so a leaning box must not count as a tall one.
            for piece, sure, corners in parts or ((text, score, box),):
                c = np.asarray(corners, float)
                x0, x1, y = c[:, 0].min(), c[:, 0].max(), c[:, 1].mean()
                if str(piece).strip():
                    words.append(Word(str(piece).strip(), float(x0), float(y - tall / 2), float(x1), float(y + tall / 2), float(sure), i))
        return words, slopes


def _sure(words: list[Word]) -> float:
    return float(np.mean([w.score for w in words])) if words else 0.0


def straighten(words: list[Word], slopes: list[tuple[float, float, float, float]]) -> list[Word]:
    """Moves every word up or down as if the page had been photographed straight from above. The lean
    of a row grows evenly from the top of the page to the bottom."""
    if len(slopes) < 3:
        return words
    s = np.array(slopes)
    y, lean, weight = s[:, 1], s[:, 2], np.sqrt(s[:, 3])
    middle, spread = y.mean(), max(np.ptp(y), 1.0)
    A = np.stack([np.ones_like(y), (y - middle) / spread], 1)
    fit = np.zeros(2)
    for _ in range(8):  # least squares that forgives a few wrong boxes
        fit = np.linalg.lstsq(A * weight[:, None], lean * weight, rcond=None)[0]
        off = np.abs(lean - A @ fit)
        weight = np.sqrt(s[:, 3]) / (1 + (off / max(np.median(off), 1e-4) / 3) ** 2)
    a, b = fit[0] - fit[1] * middle / spread, fit[1] / spread
    left = min(w.x0 for w in words)
    out = []
    for w in words:
        dx = (w.x0 + w.x1) / 2 - left
        moved = (w.y - a * dx) / (1 + b * dx) - w.y
        out.append(replace(w, y0=w.y0 + moved, y1=w.y1 + moved))
    return out


def open_picture(data: bytes) -> np.ndarray:
    from PIL import Image, ImageOps, UnidentifiedImageError

    Image.MAX_IMAGE_PIXELS = 80_000_000
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.draft("RGB", (LONGEST, LONGEST))
            return cv2.cvtColor(np.array(ImageOps.exif_transpose(im).convert("RGB")), cv2.COLOR_RGB2BGR)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError) as e:
        raise NotReadable("This picture cannot be opened.") from e


def _text_layer(page: Any) -> Sheet:
    width, height = page.get_size()
    tp = page.get_textpage()
    try:
        words: list[Word] = []
        text, box, line = "", None, 0
        text_all = tp.get_text_range()
        n = tp.count_chars()
        # `get_text_range` can differ in length from the characters on some files; ask one by one then.
        single = len(text_all) != n

        def push() -> None:
            nonlocal text, box
            if text and box:
                words.append(Word(text, box[0], height - box[3], box[2], height - box[1], 1.0, line))
            text, box = "", None

        for i in range(min(n, 20_000)):
            ch = tp.get_text_range(i, 1) if single else text_all[i]
            if ch in "\r\n":
                push()
                line += 1
                continue
            if ch.isspace() or not ch:
                push()
                continue
            x0, y0, x1, y1 = tp.get_charbox(i, loose=True)
            if box and (x0 - box[2] > 0.35 * (y1 - y0) or x0 < box[0] - 1 or abs(y0 - box[1]) > 0.5 * (y1 - y0)):
                push()
            text += ch
            box = (x0, y0, x1, y1) if box is None else (min(box[0], x0), min(box[1], y0), max(box[2], x1), max(box[3], y1))
        push()
        return Sheet(words, width, height, "text")
    finally:
        tp.close()


def preview(data: bytes, mime: str) -> np.ndarray:
    """First page as a picture, for the screen."""
    if mime == "application/pdf" or data[:5] == b"%PDF-":
        import pypdfium2

        try:
            pdf = pypdfium2.PdfDocument(data)
            page = pdf[0]
            return cv2.cvtColor(np.array(page.render(scale=min(150 / 72, 1800 / max(page.get_size()))).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR)
        except (pypdfium2.PdfiumError, IndexError) as e:
            raise NotReadable("This PDF cannot be opened. It may be damaged or have a password.") from e
    return open_picture(data)
