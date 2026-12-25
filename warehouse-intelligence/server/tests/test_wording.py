"""What the system says: complete in both languages, and never an accusation."""

from __future__ import annotations

import datetime as dt
import re
import string
from pathlib import Path

import pytest

import wi
from wi.assistant.say import EXAMPLES, SAY
from wi.core import wording
from wi.core.money import rupees, to_paisa
from wi.core.tell import cases, events
from wi.core.wording import (
    BILL_REASONS,
    CASES,
    CHOICES,
    EVENTS,
    FIELDS,
    LEARNING,
    NOTICES,
    OUTCOMES,
    QUESTIONS,
    REPORT,
    WHATSAPP,
    WORDS,
    fill,
)

HOME = Path(wi.__file__).parent
TABLES = {"events": EVENTS, "fields": FIELDS, "outcomes": OUTCOMES, "questions": QUESTIONS, "words": WORDS, "bills": BILL_REASONS, "learning": LEARNING, "report": REPORT, "notices": NOTICES, "whatsapp": WHATSAPP, "assistant": SAY, "examples": EXAMPLES,
          "case titles": {k: v[0] for k, v in CASES.items()}, "case texts": {k: v[1] for k, v in CASES.items()}}
ACCUSING = re.compile(r"(?i)\b(theft|thie(f|ves)|steal\w*|stole\w*|rob(bed|bery)?|fraud\w*|cheat\w*|suspect\w*|suspici\w*|guilt\w*|accus\w*|crim\w*|culprit|dishonest\w*|chor\w*|mashkook|mujrim)\b|چور|چوری|مشکوک|مجرم|ملزم|فراڈ|دھوک|بے ایمان|الزام")


def fields(text: str) -> set[str]:
    return {name for _, name, _, _ in string.Formatter().parse(text) if name}


@pytest.mark.parametrize("table", sorted(TABLES))
def test_both_languages_say_the_same_things(table):
    for key, (en, ur) in TABLES[table].items():
        assert fields(en) == fields(ur), key
        assert re.search(r"[\u0600-\u06FF]", ur) or key in ("in_place", "product_line", "price_line", "presence_line", "place_line", "count_line", "bill_item"), f"{key} is not in Urdu"
        assert not re.search(r"[\u0600-\u06FF]", en), key


def test_no_sentence_accuses_anybody():
    for table in TABLES.values():
        for key, pair in table.items():
            for text in pair:
                assert not ACCUSING.search(text), f"{key}: {text}"


def test_nothing_else_in_the_program_speaks_of_theft():
    """Also comments that end up in messages, database texts and the web pages."""
    places = [p for folder in (HOME, HOME.parent.parent / "web" / "src") if folder.exists() for p in folder.rglob("*") if p.suffix in (".py", ".sql", ".ts", ".tsx", ".json") and "node_modules" not in p.parts]
    for path in places:
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            for quoted in re.findall(r"'[^']*'|\"[^\"]*\"|>[^<>{}]+<", line):
                assert not ACCUSING.search(quoted), f"{path.name}:{n}: {quoted}"


def test_every_kind_of_event_has_a_sentence():
    sql = "".join(p.read_text() for p in (HOME / "db" / "migrations").glob("*.sql"))
    python = "".join(p.read_text() for p in HOME.rglob("*.py"))
    kinds = set(re.findall(r"perform _event\('([a-z_]+)'", sql)) | set(re.findall(r"event_from_machine\",\s*\"\w+\",\s*\"([a-z_]+)\"", python))
    for a, b in re.findall(r"_event\(case when [^']*'([a-z_]+)' else '([a-z_]+)' end", sql):
        kinds |= {a, b}
    assert len(kinds) > 40
    assert kinds <= EVENTS.keys(), kinds - EVENTS.keys()


def test_every_decision_of_the_learning_has_a_reason_in_words():
    python = "".join(p.read_text() for p in (HOME / "learning").glob("*.py"))
    said = set(re.findall(r'(?:Verdict\((?:True|False), |note_once_a_day\("not_yet", |decide\(tx, "\w+", |, |else |return \w+, )"([a-z_]+)"(?=,? (?:if|else|numbers)|, \{|, verdict|, numbers|, more)', python))
    codes = {"waiting_for_answers", "one_sided", "no_training_packages", "too_few", "not_better", "too_small", "maybe_luck", "worse_camera", "better", "forgets",
             "worse_in_practice", "confirmed", "earlier_better", "may_decide_more", "must_ask_more"}
    assert codes <= LEARNING.keys() and codes <= said, codes - said
    assert all(f'"{code}"' in python for code in LEARNING.keys() - {"by_owner"})


def test_every_kind_of_case_can_be_told_and_closed():
    sql = (HOME / "db" / "migrations" / "0004_in_and_out.sql").read_text()
    kinds = set(re.findall(r"'([a-z_]+)'", sql.split("kind          text not null check (kind in (")[1].split("))")[0]))
    assert kinds == CASES.keys() == CHOICES.keys()
    assert {c for choices in CHOICES.values() for c in choices} <= OUTCOMES.keys()
    settled = set(re.findall(r"case_settled\([^;]*?'([a-z_]+)'\);", "".join(p.read_text() for p in (HOME / "db" / "migrations").glob("*.sql"))))
    assert settled <= OUTCOMES.keys(), settled - OUTCOMES.keys()


@pytest.mark.parametrize("lang", ["en", "ur"])
def test_a_working_day_in_sentences(world, lang):
    w = world
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 10, 5)
    [a, b] = w.labels(2)
    w.app.call("carton_label", w.hand, a, w.products["soap"], 48, w.zones["rack a"])
    w.app.call("carton_move_to", w.hand, a, w.zones["rack b"])
    w.app.call("carton_open", w.hand, a)
    w.app.call("carton_take", w.hand, a, 6)
    w.app.call("bulk_open", w.hand, w.products["soap"], 48, 2)
    w.app.call("stock_damage", w.owner, w.products["soap"], 3, "Wet")
    w.app.call("stock_return", w.owner, "in", w.products["soap"], 4, "Leaking")
    count = w.app.call("count_ask", w.products["soap"], "loose", None, None, "asked")
    w.app.call("count_enter", w.hand, count, 90)
    w.app.call("count_decide", w.owner, count, True, "ok")
    r = w.app.call("receiving_open", w.hand, w.supplier, None, "LEB-1234")["id"]
    w.app.call("receiving_label", w.hand, r, b, w.products["tea"], 24)
    w.app.call("receiving_count", w.hand, r, w.products["tea"], 24, 3)
    w.app.call("receiving_done", w.hand, r)
    w.app.call("receiving_verify", w.owner, r)
    d = w.app.call("dispatch_create", w.owner, w.customer, [{"product": w.products["tea"], "pack": 24, "cartons": 2}])["id"]
    w.app.call("dispatch_authorise", w.owner, d)
    w.app.call("dispatch_load_carton", w.hand, d, b)
    w.app.call("dispatch_load_count", w.hand, d, w.products["tea"], 24, 1, 0)
    w.app.call("dispatch_close", w.hand, d)
    w.app.call("payment_record", w.owner, w.supplier, 1250000)
    w.worker.call("event_from_machine", "camera", "movement_seen", "movement", w.people["owner"], {"direction": "inside", "from": w.zones["rack a"], "to": w.zones["rack b"]}, {})
    told = events(w.app, "true", (), lang, "Asia/Karachi", 200)
    assert len(told) > 20
    for e in told:
        assert "–" not in e["text"], (e["kind"], e["text"])
        assert "{" not in e["text"]
        assert not ACCUSING.search(e["text"])
    text = " | ".join(e["text"].replace("\u2068", "").replace("\u2069", "") for e in told)
    for part in {"en": ["Hand moved carton C-000001-8 to rack b", "Hand took 6 pieces from carton C-000001-8; 42 pieces left inside", "Owner recorded a payment of Rs 12,500 to Karachi Traders", "Hand opened 2 cartons of Soap",
                        "A camera saw a carton being carried: from rack a to rack b", "Owner approved dispatch D-0001"],
                 "ur": ["Hand نے کارٹن C-000001-8 کو rack b میں رکھا", "Owner نے Karachi Traders کو Rs 12,500 ادائیگی درج کی"]}[lang]:
        assert part in text, part


def test_a_case_in_sentences(world):
    w = world
    w.app.call("stock_opening", w.owner, w.products["soap"], 48, 10, 5)
    count = w.app.call("count_ask", w.products["soap"], "loose", None, None, "asked")
    w.app.call("count_enter", w.hand, count, 1)
    camera = w.app.insert("camera", {"name": "Door", "main_url": "x", "sub_url": "y"})["id"]
    at = dt.datetime(2026, 12, 24, 9, 5, tzinfo=dt.UTC)
    w.worker.call("case_open", "out_without_dispatch", "movement", camera, {"first": at.isoformat(), "last": (at + dt.timedelta(minutes=4)).isoformat(), "movements": 3, "cartons": 3}, 5.0, {})
    w.worker.call("case_open", "camera_problem", "camera", camera, {"status": "covered"}, 6.0, {})
    w.worker.call("case_open", "after_hours", "presence", camera, {"first": at.isoformat(), "last": at.isoformat(), "people": 2, "zones": [w.zones["rack a"]], "visits": 1}, 7.0, {})
    w.worker.call("case_open", "gate_difference", "dispatch", camera, {"code": "D-0009", "recorded": 10, "seen": 16, "usual": 0.9}, 3.0, {})
    told = {k["kind"]: k for k in cases(w.app, "k.state = 'open'", (), "en", "Asia/Karachi")}
    assert told["out_without_dispatch"]["text"] == "24/12/2026, 2:05 pm – 2:09 pm: the cameras saw 3 cartons carried out. No approved dispatch was found for this time."
    assert told["count_difference"]["text"] == "Soap: counted 1 piece, record says 5 pieces."
    assert told["camera_problem"]["title"] == "Door is not watching"
    assert told["after_hours"]["text"] == "24/12/2026, 2:05 pm: 2 people seen in rack a."
    assert told["gate_difference"]["text"] == "D-0009: 10 on record, 16 seen (usually about 90%)."
    assert told["after_hours"]["choices"][0] == {"code": "it_was_me", "label": "It was me"}
    for k in cases(w.app, "true", (), "ur", "Asia/Karachi"):
        assert "–:" not in k["text"] and "{" not in k["text"]


def test_money_as_people_write_it():
    assert [to_paisa(t) for t in ("1,25,000", "Rs. 450/-", "1250.50", "PKR 99", "-20", "", "12a", None, 12.5)] == [12500000, 45000, 125050, 9900, -2000, None, None, None, 1250]
    assert [rupees(p) for p in (125000, 125050, -500, 0, None)] == ["Rs 1,250", "Rs 1,250.50", "-Rs 5", "Rs 0", "–"]
    assert wording.pieces(1, "en") == "1 piece"


def test_one_thing_is_not_said_like_many():
    pair = ("{n:bill does|bills do} not match", "{n} بل نہیں ملتے")
    assert fill(pair, "en", {"n": 1}) == "1 bill does not match" and fill(pair, "en", {"n": 12}) == "12 bills do not match" and fill(pair, "en", {"n": 0}) == "0 bills do not match"
    assert "1" in fill(pair, "ur", {"n": 1})
