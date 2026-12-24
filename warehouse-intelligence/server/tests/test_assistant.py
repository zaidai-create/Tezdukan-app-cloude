"""What people really write, in three ways of writing, and whether the right question is understood."""

from __future__ import annotations

import datetime as dt
import re

import pytest

from wi.assistant.answers import ANSWERS
from wi.assistant.say import EXAMPLES
from wi.assistant.talk import reply
from wi.assistant.understand import INTENTS, understand
from wi.config import Settings
from wi.core.reports import site_of
from wi.core.search import Index

# (what somebody writes, the question that is meant, the thing that is meant)
SAID = [
    # The questions from the owner's own list.
    ("How much stock is available?", "stock", None), ("Which products are running low?", "low_stock", None), ("Which cartons arrived today?", "arrived", None), ("Which invoices have discrepancies?", "bill_differences", None),
    ("Which cartons were dispatched?", "sent", None), ("Which stock movements remain unverified?", "unverified", None), ("What happened inside the warehouse today?", "happened", None), ("Show me the CCTV evidence for a particular event", "evidence", None),
    # English, short and long.
    ("stock", "stock", None), ("how many cartons do we have", "stock", None), ("total stock value", "money", None), ("what is my stock worth", "money", None), ("how much soap is left", "stock_of", "Lux Soap"), ("soap?", "stock_of", "Lux Soap"), ("how many cartons of tea", "stock_of", "Tapal Tea"),
    ("where is the shampoo", "place_of", "Sunsilk Shampoo"), ("in which rack is lux", "place_of", "Lux Soap"), ("what do I need to order", "low_stock", None), ("anything out of stock?", "low_stock", None), ("deliveries this week", "arrived", None), ("did Karachi Traders deliver yesterday", "arrived", "Karachi Traders"),
    ("what left the warehouse yesterday", "sent", None), ("dispatches today", "sent", None), ("what did we send to Bismillah Store", "sent", "Bismillah Store"), ("bills from today", "bills", None), ("pending invoices", "bills", None), ("bills that do not match", "bill_differences", None), ("is anything missing from the bills", "bill_differences", None),
    ("how much do we owe Karachi Traders", "supplier", "Karachi Traders"), ("Karachi Traders", "supplier", "Karachi Traders"), ("what do I owe", "suppliers", None), ("supplier payments", "suppliers", None), ("last price of soap", "price", "Lux Soap"), ("tea rate", "price", "Tapal Tea"),
    ("who worked today", "people", None), ("what did Hand do yesterday", "people", "Hand"), ("attendance", "people", None), ("are the cameras working", "cameras", None), ("camera status", "cameras", None), ("any problems?", "cases", None), ("what needs my attention", "cases", None), ("was anyone here last night", "presence", None),
    ("was somebody here at night", "presence", None), ("show me the video of yesterday 3 pm", "evidence", None), ("cctv of the gate at 14:30", "evidence", "gate"), ("video of the soap yesterday", "evidence", "Lux Soap"), ("which cartons were opened today", "opened", None), ("next question", "questions", None), ("how accurate is the AI", "learning", None),
    ("what should be counted", "counts", None), ("help", "help", None), ("hi", "help", None), ("thank you", "thanks", None), ("any theft today?", "cases", None), ("summary of yesterday", "happened", None), ("what happened at the gate yesterday", "happened", "gate"), ("what is in rack a", "place", "rack a"),
    # Slips of the finger.
    ("how mutch soap", "stock_of", "Lux Soap"), ("shampo stock", "stock_of", "Sunsilk Shampoo"), ("invoces with diference", "bill_differences", None), ("dispached today", "sent", None), ("runing low", "low_stock", None), ("karachi trader balance", "supplier", "Karachi Traders"),
    # Roman Urdu.
    ("kitna stock hai", "stock", None), ("kitna maal para hai", "stock", None), ("soap kitna hai", "stock_of", "Lux Soap"), ("lux ke kitne carton hain", "stock_of", "Lux Soap"), ("tea kitni bachi hai", "stock_of", "Tapal Tea"), ("shampoo kahan rakha hai", "place_of", "Sunsilk Shampoo"), ("kya khatam ho raha hai", "low_stock", None),
    ("konsi cheez kam hai", "low_stock", None), ("aaj kitna maal aya", "arrived", None), ("kal kya aya tha", "arrived", None), ("aaj kitne carton gaye", "sent", None), ("kal kitna maal gaya", "sent", None), ("Bismillah Store ko kya bheja", "sent", "Bismillah Store"), ("kis bill mein farq hai", "bill_differences", None),
    ("bill ka masla", "bill_differences", None), ("aaj ke bill dikhao", "bills", None), ("Karachi Traders ka hisab", "supplier", "Karachi Traders"), ("Karachi Traders ke kitne paise dene hain", "supplier", "Karachi Traders"), ("kis kis ke paise dene hain", "suppliers", None), ("soap ka rate kya hai", "price", "Lux Soap"),
    ("aaj kya hua", "happened", None), ("kal godown mein kya kya hua", "happened", None), ("aaj kis ne kaam kiya", "people", None), ("camera chal rahe hain", "cameras", None), ("koi masla hai", "cases", None), ("raat ko koi aya tha", "presence", None), ("kal 3 baje ki video dikhao", "evidence", None), ("gate ki video", "evidence", "gate"),
    ("soap dikhao", "stock_of", "Lux Soap"), ("what do we have", "stock", None), ("bagair record ke movement", "unverified", None), ("کن حرکتوں کی تصدیق باقی ہے؟", "unverified", None), ("aaj kitne carton khole", "opened", None), ("agla sawal", "questions", None), ("shukria", "thanks", None), ("ginti karni hai", "counts", None), ("salam", "help", None), ("koi chori to nahi hui", "cases", None), ("stock ki maliyat", "money", None),
    # Urdu.
    ("کتنا اسٹاک ہے", "stock", None), ("گودام میں کتنا مال پڑا ہے", "stock", None), ("صابن کتنا ہے", "stock_of", "Lux Soap"), ("کون سی چیز کم ہے", "low_stock", None), ("کیا ختم ہو رہا ہے", "low_stock", None), ("آج کتنا مال آیا", "arrived", None), ("کل کتنے کارٹن گئے", "sent", None), ("آج کیا ہوا", "happened", None),
    ("کس بل میں فرق ہے", "bill_differences", None), ("کل 3 بجے کی ویڈیو دکھاؤ", "evidence", None), ("آج کس نے کام کیا", "people", None), ("کیمرے چل رہے ہیں؟", "cameras", None), ("رات کو کوئی آیا تھا؟", "presence", None), ("کوئی مسئلہ ہے؟", "cases", None), ("کتنے پیسے دینے ہیں", "suppliers", None), ("شکریہ", "thanks", None), ("مدد", "help", None),
    ("کتنے کارٹن کھولے", "opened", None), ("اگلا سوال", "questions", None), ("اسٹاک کی مالیت", "money", None),
]

# Written after the words and rules above were finished. Tried once, before anything was changed for them,
# 54 of the first 73 and 68 of the next 83 were understood (docs/RESULTS.md).
LATER = [
    ("How many pieces of shampoo do I have right now?", "stock_of", "Sunsilk Shampoo"), ("is there any tea left", "stock_of", "Tapal Tea"), ("give me the full stock list", "stock", None),
    ("what's the total number of cartons in the godown", "stock", None), ("which items will finish soon", "low_stock", None), ("what should I buy this week", "low_stock", None),
    ("did anything come in this morning", "arrived", None), ("show today's receiving", "arrived", None), ("what came from Karachi Traders last week", "arrived", "Karachi Traders"),
    ("which orders went out on 12 december", "sent", None), ("how many boxes were loaded today", "sent", None), ("was anything sent to Bismillah Store last month", "sent", "Bismillah Store"),
    ("show me the latest bills", "bills", None), ("which bills have I not checked yet", "bills", None), ("did we get less than what was billed", "bill_differences", None),
    ("supplier sent fewer cartons than invoice", "bill_differences", None), ("how much money do I have to pay Karachi Traders", "supplier", "Karachi Traders"), ("total payable to all suppliers", "suppliers", None),
    ("what did we pay for tea last time", "price", "Tapal Tea"), ("cost of one soap", "price", "Lux Soap"), ("how much did I spend this month", "money", None), ("is every camera online", "cameras", None),
    ("which camera is broken", "cameras", None), ("who was working yesterday", "people", None), ("show me what Hand did today", "people", "Hand"), ("were there people in the warehouse at 2 am", "presence", None),
    ("did somebody enter after closing", "presence", None), ("play the clip from 5 pm today", "evidence", None), ("I want to see the recording of the gate yesterday evening", "evidence", "gate"),
    ("what goes unaccounted", "unverified", None), ("list movements with no record", "unverified", None), ("give me yesterday's report", "happened", None), ("tell me about last 3 days", "happened", None),
    ("which boxes were opened yesterday", "opened", None), ("how many questions are left for me", "questions", None), ("where do we keep tea", "place_of", "Tapal Tea"), ("whats stored in rack b", "place", "rack b"),
    ("is something wrong", "cases", None), ("how good is the system at recognising", "learning", None), ("mere paas kitni chai hai", "stock_of", "Tapal Tea"), ("shampoo khatam to nahi", "stock_of", "Sunsilk Shampoo"),
    ("tamam stock dikha do", "stock", None), ("kya mangwana parega", "low_stock", None), ("aaj koi maal utra", "arrived", None), ("pichle hafte Karachi Traders se kya aaya", "arrived", "Karachi Traders"),
    ("parson kya bheja tha", "sent", None), ("aaj gari mein kya load hua", "sent", None), ("naye bill konse hain", "bills", None), ("kis supplier ne kam maal diya", "bill_differences", None),
    ("Karachi Traders ka kitna baqaya hai", "supplier", "Karachi Traders"), ("sab ka hisab batao", "suppliers", None), ("chai ki qeemat kya thi", "price", "Tapal Tea"), ("is mahine kitna kharcha hua", "money", None),
    ("konsa camera band hai", "cameras", None), ("kal kaun kaun aya tha kaam par", "people", None), ("raat 2 baje koi andar tha", "presence", None), ("subah 10 baje ki recording", "evidence", None),
    ("aaj ki report do", "happened", None), ("subah se ab tak kya hua", "happened", None), ("soap ka carton kis ne khola", "opened", "Lux Soap"), ("kitne sawal baqi hain", "questions", None),
    ("chai kis rack mein hai", "place_of", "Tapal Tea"), ("sab theek hai?", "cases", None), ("میرے پاس کتنا شیمپو ہے", "stock_of", "Sunsilk Shampoo"), ("کل کون سا مال آیا تھا", "arrived", None), ("آج کی رپورٹ", "happened", None),
    ("کون سا کیمرہ خراب ہے", "cameras", None), ("کراچی ٹریڈرز کا حساب", "supplier", "Karachi Traders"), ("آج کتنے کارٹن باہر گئے", "sent", None), ("نئے بل دکھائیں", "bills", None), ("کیا منگوانا ہے", "low_stock", None),
    ("صابن کہاں رکھا ہے", "place_of", "Lux Soap"), ("کل رات کوئی اندر تھا", "presence", None),
    ("tell me the quantity of lux", "stock_of", "Lux Soap"), ("can you check how many shampoos are left in the store", "stock_of", "Sunsilk Shampoo"), ("do we still have tapal", "stock_of", "Tapal Tea"),
    ("overall inventory please", "stock", None), ("what is lying in the warehouse", "stock", None), ("anything about to finish?", "low_stock", None), ("which goods are nearly over", "low_stock", None),
    ("make me a reorder list", "low_stock", None), ("goods received on monday", "arrived", None), ("how many deliveries came yesterday", "arrived", None), ("when did karachi traders last deliver", "arrived", "Karachi Traders"),
    ("list what was sent out this week", "sent", None), ("how much tea went out yesterday", "sent", "Tapal Tea"), ("bismillah store orders", "sent", "Bismillah Store"), ("invoices received this month", "bills", None),
    ("any new invoice?", "bills", None), ("where is the mismatch in invoices", "bill_differences", None), ("which supplier delivered short", "bill_differences", None),
    ("our balance with karachi traders", "supplier", "Karachi Traders"), ("how much have I paid karachi traders", "supplier", "Karachi Traders"), ("who do we owe money to", "suppliers", None),
    ("what does one packet of tea cost us", "price", "Tapal Tea"), ("value of goods in hand", "money", None), ("purchases last month", "money", None), ("is the gate camera off", "cameras", "gate"),
    ("did any camera stop yesterday", "cameras", None), ("who is on duty", "people", None), ("what has Hand been doing since morning", "people", "Hand"), ("anybody inside after 10 pm yesterday", "presence", None),
    ("let me see the footage from 11:15 am", "evidence", None), ("pictures of the tea delivery", "evidence", "Tapal Tea"), ("cartons moved without permission", "unverified", None),
    ("what moved without a slip", "unverified", None), ("how was yesterday", "happened", None), ("what is going on right now", "happened", None), ("how many cartons did they open this week", "opened", None),
    ("pieces taken out of cartons today", "opened", None), ("ask me the questions", "questions", None), ("in which place is the soap lying", "place_of", "Lux Soap"), ("show everything in rack a", "place", "rack a"),
    ("are there any alerts", "cases", None), ("has the AI improved", "learning", None), ("what is left to count", "counts", None), ("what can I ask you", "help", None), ("sabun ke kitne dabbe pare hain", "stock_of", "Lux Soap"),
    ("chai patti ka stock batao", "stock_of", "Tapal Tea"), ("godown mein total kitne peti hain", "stock", None), ("kaunsa maal khatam hone wala hai", "low_stock", None), ("kya cheez order karni hai", "low_stock", None),
    ("kal kis ka maal aya", "arrived", None), ("is hafte kitni gariyan ayin", "arrived", None), ("aaj subah kya nikla", "sent", None), ("bismillah store wale ko kitna maal gaya", "sent", "Bismillah Store"),
    ("kitne bill check karne hain", "bills", None), ("bill aur maal ka farq dikhao", "bill_differences", None), ("karachi traders ko kitne paise diye", "supplier", "Karachi Traders"), ("kul kitna udhaar hai", "suppliers", None),
    ("lux sabun kitne ka aya tha", "price", "Lux Soap"), ("maal ki total qeemat kitni hai", "money", None), ("camery theek chal rahe hain?", "cameras", None), ("aaj kaun chutti par hai", "people", None),
    ("raat ko godown mein koi tha kya", "presence", None), ("sham 6 baje gate par kya hua", "happened", "gate"), ("kal dopahar ki video chahiye", "evidence", None), ("jo maal bina bataye gaya", "unverified", None),
    ("aaj ka haal sunao", "happened", None), ("pichle 7 din ka khulasa", "happened", None), ("chai ke carton kab khule", "opened", "Tapal Tea"), ("mujh se kya poochna hai", "questions", None),
    ("sabun konsi jagah par hai", "place_of", "Lux Soap"), ("koi gadbad to nahi", "cases", None), ("چائے کی پتی کتنی بچی ہے", "stock_of", "Tapal Tea"), ("پورے گودام کا اسٹاک بتائیں", "stock", None),
    ("کل کراچی ٹریڈرز سے کیا آیا", "arrived", "Karachi Traders"), ("آج کیا کیا بھیجا گیا", "sent", None), ("بسم اللہ اسٹور کو کتنا مال گیا", "sent", "Bismillah Store"), ("کس سپلائر نے مال کم دیا", "bill_differences", None),
    ("کل رات 2 بجے کون تھا", "presence", None), ("شیمپو کا ریٹ کیا ہے", "price", "Sunsilk Shampoo"), ("کل شام کی ویڈیو", "evidence", None), ("کتنے سوال رہ گئے", "questions", None),
    ("کون سا مال ختم ہونے والا ہے", "low_stock", None), ("ملازمین کی حاضری", "people", None),
]


@pytest.fixture
def shop(world):
    with world.app.tx() as tx:
        for key, name, brand in (("soap", "Soap", "Lux"), ("tea", "Tea", "Tapal"), ("shampoo", "Shampoo", "Sunsilk")):
            tx.run("update wi.product set name = %s, brand = %s where id = %s", (name, brand, world.products[key]))
        # A supplier's Urdu name for the soap, learned from an earlier bill.
        world.admin.run("insert into wi.product_alias (supplier_id, text_norm, product_id, pack_size, confirmed_by) values (%s, 'صابن', %s, 48, %s)", (world.supplier, world.products["soap"], world.people["owner"]))
        tx.insert("camera", {"name": "Door", "main_url": "x", "sub_url": "y", "is_gate": True})
    world.s = Settings(_env_file=None)
    return world


NAMES = {"Lux Soap": "Soap Lux", "Tapal Tea": "Tea Tapal", "Sunsilk Shampoo": "Shampoo Sunsilk"}


def test_what_people_write_is_understood(shop):
    site, index = site_of(shop.app), Index(shop.app)
    wrong = []
    for text, intent, thing in SAID + LATER:
        got = understand(shop.app, text, site, index=index)
        names = {h.name for h in got.things}
        if got.intent != intent or (thing and NAMES.get(thing, thing) not in names) or (thing is None and names):
            wrong.append((text, intent, thing, got.intent, sorted(names), sorted(got.groups)))
    assert not wrong, f"{len(wrong)} of {len(SAID + LATER)}:\n" + "\n".join(map(str, wrong))


def test_every_kind_of_question_has_an_answer():
    assert set(INTENTS) | {"unknown"} == set(ANSWERS)


@pytest.mark.parametrize("lang", ["en", "ur"])
def test_the_examples_it_offers_are_understood(shop, lang):
    site = site_of(shop.app)
    meant = {"stock": "stock", "low": "low_stock", "arrived": "arrived", "sent": "sent", "differences": "bill_differences", "unverified": "unverified", "happened": "happened", "proof": "evidence", "owed": "suppliers", "people": "people", "cameras": "cameras", "check": "cases"}
    assert meant.keys() == EXAMPLES.keys()
    for key, pair in EXAMPLES.items():
        assert understand(shop.app, pair[lang == "ur"], site).intent == meant[key], pair


OWNER = {"role": "owner", "language": "en"}


@pytest.mark.parametrize("lang", ["en", "ur"])
def test_every_answer_can_be_given_in_an_empty_warehouse(shop, lang):
    for text, _, _ in SAID + LATER:
        a = reply(shop.app, shop.s, {**OWNER, "language": lang}, text)
        said = " ".join(a.plain())
        assert a.title and "{" not in said and "None" not in said and not re.search(r"(^|: |, )–", said), (text, a)


@pytest.fixture
def busy(shop):
    """A day with stock, a short delivery, a dispatch, an opened carton and a bill."""
    w = shop
    soap, tea = w.products["soap"], w.products["tea"]
    w.app.call("stock_opening", w.owner, soap, 48, 60, 80)
    [a, b] = w.labels(2)
    w.app.call("carton_label", w.hand, a, soap, 48, w.zones["rack a"])
    with w.app.tx() as tx:
        i = tx.insert("invoice", {"supplier_id": w.supplier, "number": "KT-77", "invoice_date": dt.date.today(), "total_paisa": 1200_00}, "id")["id"]
        tx.insert("invoice_line", {"invoice_id": i, "pos": 1, "description": "Tapal Tea 24", "product_id": tea, "product_from": "person", "cartons": 5, "pack_size": 24, "rate_paisa": 10_00, "amount_paisa": 1200_00})
    w.app.call("invoice_confirm", w.owner, i)
    r = w.app.call("receiving_open", w.hand, w.supplier, i, None)["id"]
    w.app.call("receiving_label", w.hand, r, b, tea, 24)
    w.app.call("receiving_count", w.hand, r, tea, 24, 4)  # four in all, one of them with a label
    w.app.call("receiving_done", w.hand, r)
    w.app.call("receiving_verify", w.owner, r)
    d = w.app.call("dispatch_create", w.owner, w.customer, [{"product": soap, "pack": 48, "cartons": 2}])["id"]
    w.app.call("dispatch_authorise", w.owner, d)
    w.app.call("dispatch_load_count", w.hand, d, soap, 48, 2, 0)
    w.app.call("dispatch_close", w.hand, d)
    w.app.call("carton_open", w.hand, a)
    w.app.call("carton_take", w.hand, a, 5)
    w.code, w.bill = a, i
    return w


def say(w, text, lang="en", role="owner"):
    a = reply(w.app, w.s, {"role": role, "language": lang}, text)
    return a, " | ".join([a.title, *(x.text for x in a.lines)])


def test_numbers_come_from_the_records(busy):
    w = busy
    a, text = say(w, "how much soap is there")
    # 60 cartons and 80 loose, one of the cartons was labelled, two left, five pieces taken to the shelf.
    assert a.title == f"Soap Lux: {58 * 48 + 80:,} pieces in stock"
    assert "57 cartons closed, without label" in text and "1 carton open, 43 pieces inside" in text and "85 pieces loose on the shelf" in text
    a, text = say(w, "which bills do not match")
    assert a.title == "1 bills do not match the goods that came" and "Bill KT-77, Karachi Traders: Tea Tapal: 24 pieces missing (Rs 240)" in text
    a, text = say(w, "which cartons arrived today?")
    assert a.title == "Today: 4 cartons arrived in 1 deliveries" and "Tea Tapal: 96 pieces (4 cartons)" in text and "does not match the bill" in text
    a, text = say(w, "which cartons were dispatched today")
    assert a.title == "Today: 2 cartons left in 1 dispatches" and "to Bismillah Store" in text
    a, text = say(w, "Karachi Traders ka hisab")
    assert a.title == "Karachi Traders: Rs 1,200 to pay" and "Missing or damaged goods worth Rs 240" in text
    a, text = say(w, "tea rate")
    assert a.title == "Tea Tapal: Rs 10 for one piece"
    a, text = say(w, w.code)
    assert a.title == f"Carton {w.code}: Soap Lux, open" and "43 pieces inside" in text and "In rack a, scanned by a person" in text and "Hand took 5 pieces" in text
    a, text = say(w, "which cartons were opened today")
    assert a.title == "Today: 1 carton opened, 5 pieces taken out"
    a, text = say(w, "who worked today")
    assert "Hand: " in text and "Owner: " in text
    a, text = say(w, "KT-77")
    assert a.title == "Bill KT-77 from Karachi Traders: Rs 1,200" and "Goods received: 96 pieces of 120 pieces" in text
    a, text = say(w, "what happened today")
    assert a.title == "Today" and "Came in: 4 cartons in 1 deliveries" in text and "Record seal" in text


def test_the_same_in_urdu(busy):
    a, text = say(busy, "صابن کتنا ہے", "ur")
    assert "2,864 پیس" in a.title and "57 کارٹن" in text
    a, text = say(busy, "kis bill mein farq hai", "ur")
    assert "KT-77" in text and "24 پیس" in text


def test_a_worker_does_not_see_money_or_people(busy):
    for text in ("what do I owe", "tea rate", "who worked today", "what happened today", "any problems", "bills today"):
        a, _ = say(busy, text, role="worker")
        assert a.title == "Only the owner can see this" and not a.lines, text
    a, text = say(busy, "how much soap", role="worker")
    assert "2,864 pieces" in a.title and "Rs" not in text
    a, _ = say(busy, "help", role="worker")
    assert not any("owe" in e or "bill" in e for e in a.examples)


def test_several_products_fit_one_word(shop):
    w = shop
    for name, pack, n in (("Soap Lemon", 24, 4), ("Soap Rose", 24, 2)):
        p = w.app.insert("product", {"name": name, "brand": "Lux", "pieces_per_carton": pack})["id"]
        w.app.call("stock_opening", w.owner, p, pack, n, 0)
    a, text = say(w, "lux kitna hai")
    assert a.title == "3 products fit “lux”: 144 pieces together" and "Soap Lemon Lux: 96 pieces (4 cartons)" in text


def test_what_is_not_understood_is_said(shop):
    a, _ = say(shop, "blue elephants dancing")
    assert a.intent == "unknown" and len(a.examples) == 4


class Chooser:
    """Stands in for the cloud model: it may only name one of our own questions."""

    def __init__(self, *said):
        self.said, self.asked = said, []

    def answer(self, sentence, known):
        self.asked.append(sentence)
        return self.said


def test_the_cloud_only_names_the_question(busy, monkeypatch):
    from wi.cloud import Cloud

    chooser = Chooser("stock_of", "lux soap", None)
    monkeypatch.setattr(Cloud, "choose_question", chooser.answer)
    monkeypatch.setattr(Cloud, "on", property(lambda self: True))
    a, _ = say(busy, "give me the lowdown on the bathing bars")
    assert chooser.asked and "2,864 pieces" in a.title
    say(busy, "how much soap")
    assert len(chooser.asked) == 1, "a clear question never leaves this computer"
