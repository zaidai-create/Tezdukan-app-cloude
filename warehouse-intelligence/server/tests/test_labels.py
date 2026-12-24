"""Labels are printed to a real PDF, turned into a picture and read back the way a camera and a phone do."""

from __future__ import annotations

import cv2
import numpy as np
import pypdfium2
import pytest
import zxingcpp

from wi.core.labels import BADGE, CARTON, SHEETS, badges, carton_labels, place_signs, tag_modules, tag_picture
from wi.vision.tags import TagReader


def pages(pdf: bytes, dpi: int = 110) -> list[np.ndarray]:
    return [cv2.cvtColor(np.array(p.render(scale=dpi / 72).to_pil().convert("RGB")), cv2.COLOR_RGB2BGR) for p in pypdfium2.PdfDocument(pdf)]


def test_a_tag_is_drawn_as_the_reader_expects():
    assert tag_modules(CARTON, 0).shape == (9, 9)
    assert tag_modules(BADGE, 0).shape == (10, 10)
    with pytest.raises(ValueError, match="no tag"):
        tag_modules(CARTON, 2115)
    picture = cv2.copyMakeBorder(tag_picture(CARTON, 1234, 110), 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=200)
    [tag] = TagReader()(picture)
    assert (tag.family, tag.number) == (CARTON, 1234)


@pytest.mark.parametrize("sheet", sorted(SHEETS))
def test_every_printed_label_reads_back_as_itself(sheet):
    want = [("C-000001-8", 7), ("C-000002-6", 2114), ("C-123456-6", 900), ("C-000004-2", 0), ("C-000005-9", 33)]
    got_tags, got_codes = set(), set()
    for page in pages(carton_labels(want, "Test godown", sheet)):
        got_tags |= {t.number for t in TagReader()(page) if t.family == CARTON}
        got_codes |= {r.text for r in zxingcpp.read_barcodes(page, formats=zxingcpp.BarcodeFormat.QRCode)}
    assert got_tags == {tag for _, tag in want}
    assert got_codes == {code for code, _ in want}


def test_a_label_without_a_camera_number_still_works_for_phones():
    [page] = pages(carton_labels([("C-000001-8", None)], "Test godown"))
    assert zxingcpp.read_barcodes(page, formats=zxingcpp.BarcodeFormat.QRCode)[0].text == "C-000001-8"
    assert TagReader()(page) == []


def test_badges_and_place_signs():
    [page] = pages(badges([("Bilal", 3), ("Muhammad Abdul Rehman Qureshi", 199)], "Test godown"))
    assert {(t.family, t.number) for t in TagReader()(page)} == {(BADGE, 3), (BADGE, 199)}
    [page] = pages(place_signs([("Rack A", 200), ("Receiving", 586)], "Test godown"), 80)
    assert {t.number for t in TagReader()(page)} == {200, 586}
    assert {r.text for r in zxingcpp.read_barcodes(page, formats=zxingcpp.BarcodeFormat.QRCode)} == {"P-200", "P-586"}
