"""Every sentence the system says about events, cases and questions, in English and Urdu.

One rule stands above style: a sentence states what was seen and what is recorded. It never says or
hints that a person did something wrong. `tests/test_wording.py` refuses such words."""

from __future__ import annotations

import datetime as dt
import string
from collections.abc import Mapping
from typing import Any
from zoneinfo import ZoneInfo

from .money import rupees

LANGUAGES = ("en", "ur")

# kind of event: (English, Urdu). {who} is the person who did it.
EVENTS: dict[str, tuple[str, str]] = {
    "site_created": ("The warehouse “{site}” was set up", "گودام “{site}” بنایا گیا"),
    "signed_in": ("{who} signed in", "{who} نے سائن اِن کیا"),
    "person_added": ("{who} added {name}", "{who} نے {name} کو شامل کیا"),
    "person_changed": ("{who} changed the details of {name}", "{who} نے {name} کی تفصیل بدلی"),
    "pin_reset": ("{person} got a new PIN on the warehouse computer. All their phones were signed out", "{person} کا نیا پِن گودام کے کمپیوٹر پر لگایا گیا۔ ان کے تمام فون سائن آؤٹ ہو گئے"),
    "permission_changed": ("{who} changed what the role “{role}” may do", "{who} نے “{role}” کے اختیارات بدلے"),
    "shift_started": ("{person} started work", "{person} نے کام شروع کیا"),
    "shift_ended": ("{person} finished work", "{person} نے کام ختم کیا"),
    "labels_printed": ("{who} printed {count} labels", "{who} نے {count} لیبل چھاپے"),
    "carton_labelled": ("{who} put label {carton} on a carton of {product} ({pieces})", "{who} نے {product} کے کارٹن پر لیبل {carton} لگایا ({pieces})"),
    "carton_moved": ("{who} moved carton {carton} to {to}", "{who} نے کارٹن {carton} کو {to} میں رکھا"),
    "carton_opened": ("{who} opened carton {carton} of {product} ({pieces})", "{who} نے {product} کا کارٹن {carton} کھولا ({pieces})"),
    "cartons_opened": ("{who} opened {cartons} of {product}", "{who} نے {product} کے {cartons} کھولے"),
    "pieces_taken": ("{who} took {pieces} from carton {carton}; {left} left inside", "{who} نے کارٹن {carton} سے {pieces} نکالے؛ {left} باقی ہیں"),
    "opening_stock": ("{who} entered the opening stock of {product}", "{who} نے {product} کا ابتدائی اسٹاک درج کیا"),
    "stock_damaged": ("{who} wrote off {pieces} of {product} as damaged", "{who} نے {product} کے {pieces} خراب مال میں ڈالے"),
    "customer_return": ("{who} recorded {pieces} of {product} returned by a customer", "{who} نے گاہک سے واپس آئے {product} کے {pieces} درج کیے"),
    "supplier_return": ("{who} recorded {pieces} of {product} returned to the supplier", "{who} نے سپلائر کو واپس گئے {product} کے {pieces} درج کیے"),
    "stock_counted": ("{who} counted {product}: {counted}, record said {expected}", "{who} نے {product} گنا: {counted}، ریکارڈ میں {expected}"),
    "count_approved": ("{who} approved the count of {product}: now {counted}", "{who} نے {product} کی گنتی منظور کی: اب {counted}"),
    "count_rejected": ("{who} did not accept the count of {product}", "{who} نے {product} کی گنتی منظور نہیں کی"),
    "stock_undone": ("{who} undid a stock entry: {reason}", "{who} نے اسٹاک کا ایک اندراج واپس لیا: {reason}"),
    "invoice_received": ("Bill {invoice} arrived", "بل {invoice} آیا"),
    "invoice_typed": ("{who} started to enter a bill by hand", "{who} نے ایک بل ہاتھ سے درج کرنا شروع کیا"),
    "document_added": ("{who} added a paper to read", "{who} نے پڑھنے کے لیے ایک کاغذ شامل کیا"),
    "invoice_read": ("Bill {invoice} was read: {total}", "بل {invoice} پڑھا گیا: {total}"),
    "document_failed": ("A document could not be read", "ایک کاغذ پڑھا نہیں جا سکا"),
    "invoice_confirmed": ("{who} confirmed bill {invoice}: {total}", "{who} نے بل {invoice} کی تصدیق کی: {total}"),
    "invoice_cancelled": ("{who} cancelled bill {invoice}", "{who} نے بل {invoice} منسوخ کیا"),
    "invoice_linked": ("{who} linked delivery {code} to its bill", "{who} نے ڈیلیوری {code} کو اس کے بل سے جوڑا"),
    "payment_recorded": ("{who} recorded a payment of {amount} to {supplier}", "{who} نے {supplier} کو {amount} ادائیگی درج کی"),
    "payment_undone": ("{who} undid a payment of {amount}", "{who} نے {amount} کی ادائیگی واپس لی"),
    "case_opened": ("To check: {case}", "دیکھنے کے لیے: {case}"),
    "case_settled": ("Solved by itself: {case}", "خود حل ہو گیا: {case}"),
    "case_closed": ("{who} closed “{case}”: {outcome}", "{who} نے “{case}” بند کیا: {outcome}"),
    "delivery_opened": ("{who} opened delivery {code}", "{who} نے ڈیلیوری {code} کھولی"),
    "delivery_line_counted": ("{who} counted {cartons} of {product} in {receiving}", "{who} نے {receiving} میں {product} کے {cartons} گنے"),
    "label_removed": ("{who} removed label {carton}", "{who} نے لیبل {carton} ہٹایا"),
    "delivery_counted": ("{who} finished counting delivery {code}", "{who} نے ڈیلیوری {code} کی گنتی مکمل کی"),
    "delivery_cancelled": ("{who} cancelled delivery {code}", "{who} نے ڈیلیوری {code} منسوخ کی"),
    "delivery_verified": ("{who} approved delivery {code}. The goods are now in stock", "{who} نے ڈیلیوری {code} منظور کی۔ مال اب اسٹاک میں ہے"),
    "dispatch_created": ("{who} prepared dispatch {code}", "{who} نے ڈسپیچ {code} تیار کیا"),
    "dispatch_authorised": ("{who} approved dispatch {code}", "{who} نے ڈسپیچ {code} منظور کیا"),
    "loading_started": ("{who} started loading {code}", "{who} نے {code} کی لوڈنگ شروع کی"),
    "carton_loaded": ("{who} loaded carton {carton} on {dispatch}", "{who} نے کارٹن {carton} کو {dispatch} پر لوڈ کیا"),
    "carton_unloaded": ("{who} took carton {carton} off {dispatch}", "{who} نے کارٹن {carton} کو {dispatch} سے اتارا"),
    "goods_loaded": ("{who} loaded {cartons} of {product} on {dispatch}", "{who} نے {dispatch} پر {product} کے {cartons} لوڈ کیے"),
    "dispatch_closed": ("{who} closed dispatch {code}. The goods left stock", "{who} نے ڈسپیچ {code} بند کیا۔ مال اسٹاک سے نکل گیا"),
    "dispatch_cancelled": ("{who} cancelled dispatch {code}", "{who} نے ڈسپیچ {code} منسوخ کیا"),
    "owner_asked": ("{who} asked the owner about dispatch {code}", "{who} نے ڈسپیچ {code} کے بارے میں مالک سے پوچھا"),
    "thing_added": ("{who} added {what} “{name}”", "{who} نے {what} “{name}” شامل کیا"),
    "thing_changed": ("{who} changed {what} “{name}”: {changes}", "{who} نے {what} “{name}” میں تبدیلی کی: {changes}"),
    "settings_changed": ("{who} changed the settings: {changes}", "{who} نے ترتیبات بدلیں: {changes}"),
    "movement_seen": ("{camera} saw a carton being carried: {way}", "{camera} نے کارٹن لے جاتے دیکھا: {way}"),
    "movement_answered": ("{who} answered “{answer}” for a movement", "{who} نے ایک حرکت پر “{answer}” کہا"),
    "movement_explained": ("{who} explained a movement", "{who} نے ایک حرکت کی وضاحت کی"),
    "question_answered": ("{who} answered a question: {answer}", "{who} نے ایک سوال کا جواب دیا: {answer}"),
    "boxes_corrected": ("{who} corrected the cartons marked in a picture", "{who} نے تصویر میں کارٹن کے نشان درست کیے"),
    "model_changed": ("The AI model for “{task}” is now version {version}", "“{task}” کا اے آئی ماڈل اب ورژن {version} ہے"),
    "camera_back": ("{camera} is working again", "{camera} دوبارہ چل رہا ہے"),
    "camera_stopped": ("{camera} stopped watching: {status}", "{camera} نے دیکھنا بند کیا: {status}"),
}

# kind of case: (title, what is known), each in English and Urdu.
CASES: dict[str, tuple[tuple[str, str], tuple[str, str]]] = {
    "out_without_dispatch": (
        ("Goods went out without a dispatch", "مال ڈسپیچ کے بغیر باہر گیا"),
        ("{time}: the cameras saw {cartons} carried out. No approved dispatch was found for this time.", "{time}: کیمروں نے {cartons} باہر جاتے دیکھے۔ اس وقت کا کوئی منظور شدہ ڈسپیچ نہیں ملا۔")),
    "in_without_delivery": (
        ("Goods came in without a delivery record", "مال ڈیلیوری کے اندراج کے بغیر آیا"),
        ("{time}: the cameras saw {cartons} carried in. No delivery was opened on the phone.", "{time}: کیمروں نے {cartons} اندر آتے دیکھے۔ فون پر کوئی ڈیلیوری نہیں کھولی گئی۔")),
    "delivery_difference": (
        ("Bill and received goods differ", "بل اور آئے ہوئے مال میں فرق ہے"),
        ("Bill {invoice}: {lines}", "بل {invoice}: {lines}")),
    "dispatch_difference": (
        ("Loaded goods differ from the approval", "لوڈ کیا گیا مال منظوری سے مختلف ہے"),
        ("Dispatch {code}: {lines}", "ڈسپیچ {code}: {lines}")),
    "count_difference": (
        ("A count differs from the record", "گنتی ریکارڈ سے مختلف ہے"),
        ("{product}: counted {counted}, record says {expected}.", "{product}: گنتی {counted}، ریکارڈ {expected}۔")),
    "carton_seen_after_dispatch": (
        ("A dispatched carton was seen again", "بھیجا گیا کارٹن دوبارہ نظر آیا"),
        ("Carton {carton} is recorded as gone since {gone}, but {camera} read its label at {seen}.", "کارٹن {carton} کا {gone} سے جانا درج ہے، مگر {camera} نے {seen} پر اس کا لیبل پڑھا۔")),
    "carton_not_seen": (
        ("A carton is no longer in view", "ایک کارٹن اب نظر نہیں آ رہا"),
        ("{camera} read the label of carton {carton} on most days. It was last read at {last}. No move is recorded.", "{camera} اکثر دن کارٹن {carton} کا لیبل پڑھتا تھا۔ آخری بار {last} پر پڑھا۔ کوئی حرکت درج نہیں۔")),
    "opening_without_record": (
        ("A carton went to the opening table", "ایک کارٹن کھولنے کی میز پر گیا"),
        ("{time}: a carton was brought to the opening table. No opening was recorded after that.", "{time}: ایک کارٹن کھولنے کی میز پر لایا گیا۔ اس کے بعد کھولنے کا اندراج نہیں ہوا۔")),
    "after_hours": (
        ("Somebody was here outside working hours", "کام کے اوقات کے باہر کوئی یہاں تھا"),
        ("{time}: {people} seen{where}.", "{time}: {people} نظر آئے{where}۔")),
    "invoice_check": (
        ("Please check a bill", "ایک بل دیکھ لیں"),
        ("Bill {invoice} from {supplier}: {reasons}", "{supplier} کا بل {invoice}: {reasons}")),
    "invoice_duplicate": (
        ("This bill may have come twice", "یہ بل شاید دو بار آیا ہے"),
        ("Bill {invoice} looks like bill {other}.", "بل {invoice} بل {other} جیسا ہے۔")),
    "camera_problem": (
        ("{camera} is not watching", "{camera} نہیں دیکھ رہا"),
        ("Since {since}: {status}.", "{since} سے: {status}۔")),
    "gate_difference": (
        ("Cameras and records differ at the gate", "گیٹ پر کیمروں اور ریکارڈ میں فرق ہے"),
        ("{code}: {recorded} on record, {seen} seen{usual}.", "{code}: ریکارڈ میں {recorded}، نظر آئے {seen}{usual}۔")),
}

# What a person can say when closing a case. The first ones are the most common.
OUTCOMES: dict[str, tuple[str, str]] = {
    "dispatch_was_forgotten": ("The dispatch was not written down", "ڈسپیچ لکھنا رہ گیا تھا"),
    "delivery_was_forgotten": ("The delivery was not written down", "ڈیلیوری لکھنا رہ گئی تھی"),
    "not_goods": ("Not goods: empty cartons or scrap", "مال نہیں تھا: خالی کارٹن یا کباڑ"),
    "own_use": ("Taken with permission", "اجازت سے لیا گیا"),
    "customer_return": ("Returned by a customer", "گاہک نے واپس کیا"),
    "to_supplier": ("Returned to the supplier", "سپلائر کو واپس گیا"),
    "other_store": ("Moved between our own stores", "اپنے ہی گوداموں کے درمیان"),
    "supplier_will_send": ("The supplier will send the rest", "سپلائر باقی مال بھیجے گا"),
    "supplier_credit": ("The supplier will reduce the bill", "سپلائر بل کم کرے گا"),
    "accepted": ("Accepted as it is", "ایسے ہی قبول کیا"),
    "counted_wrong": ("The count was wrong", "گنتی غلط تھی"),
    "came_back": ("The carton came back", "کارٹن واپس آ گیا"),
    "never_loaded": ("It was never loaded", "یہ لوڈ ہی نہیں ہوا"),
    "empty_carton": ("Only the empty carton is here", "صرف خالی کارٹن یہاں ہے"),
    "found": ("Found", "مل گیا"),
    "label_hidden": ("The label is hidden", "لیبل چھپ گیا ہے"),
    "still_looking": ("Not found, still looking", "نہیں ملا، تلاش جاری ہے"),
    "recorded_now": ("Recorded now", "اب درج کر دیا"),
    "not_opened": ("The carton was not opened", "کارٹن نہیں کھولا گیا"),
    "it_was_me": ("It was me", "میں تھا"),
    "staff_allowed": ("Staff, with permission", "عملہ، اجازت سے"),
    "not_known": ("I do not know who it was", "معلوم نہیں کون تھا"),
    "not_a_bill": ("This is not a bill", "یہ بل نہیں ہے"),
    "same_bill": ("The same bill", "وہی بل ہے"),
    "different_bill": ("A different bill", "الگ بل ہے"),
    "fixed": ("It is fixed", "ٹھیک ہو گیا"),
    "trolley": ("Several at once, on a trolley", "ٹرالی پر کئی ایک ساتھ"),
    "record_is_right": ("The record is right", "ریکارڈ درست ہے"),
    "record_corrected": ("The record was corrected", "ریکارڈ درست کر دیا گیا"),
    "other": ("Something else", "کچھ اور"),
    # Set by the system when the facts changed.
    "record_found": ("A matching record was found", "متعلقہ اندراج مل گیا"),
    "not_a_movement": ("It was not a carton", "یہ کارٹن نہیں تھا"),
    "explained": ("Explained by a person", "کسی نے وضاحت کر دی"),
    "now_matches": ("The numbers now match", "اب تعداد برابر ہے"),
    "counts_fit": ("The numbers fit", "تعداد ٹھیک ہے"),
    "counted_again": ("Counted again: it matches", "دوبارہ گنتی: برابر ہے"),
    "approved": ("The count was approved", "گنتی منظور ہوئی"),
    "rejected": ("The count was not accepted", "گنتی منظور نہیں ہوئی"),
    "confirmed": ("The bill was confirmed", "بل کی تصدیق ہو گئی"),
    "cancelled": ("Cancelled", "منسوخ"),
    "closed": ("The dispatch was closed", "ڈسپیچ بند ہو گیا"),
    "seen_again": ("The label was read again", "لیبل دوبارہ پڑھا گیا"),
    "camera_works_again": ("The camera works again", "کیمرہ دوبارہ چل رہا ہے"),
}

CHOICES: dict[str, tuple[str, ...]] = {
    "out_without_dispatch": ("dispatch_was_forgotten", "not_goods", "to_supplier", "own_use", "other_store", "other"),
    "in_without_delivery": ("delivery_was_forgotten", "customer_return", "not_goods", "other_store", "other"),
    "delivery_difference": ("supplier_will_send", "supplier_credit", "accepted", "counted_wrong", "other"),
    "dispatch_difference": ("record_corrected", "other"),
    "count_difference": (),  # approve or reject the count itself
    "carton_seen_after_dispatch": ("came_back", "never_loaded", "empty_carton", "other"),
    "carton_not_seen": ("found", "label_hidden", "still_looking", "other"),
    "opening_without_record": ("recorded_now", "not_opened", "other"),
    "after_hours": ("it_was_me", "staff_allowed", "not_known", "other"),
    "invoice_check": (),  # confirm or cancel the bill itself
    "invoice_duplicate": ("same_bill", "different_bill"),
    "camera_problem": ("fixed", "other"),
    "gate_difference": ("record_is_right", "trolley", "record_corrected", "other"),
}

QUESTIONS: dict[str, tuple[str, str]] = {
    "is_movement": ("Is somebody really carrying goods here?", "کیا یہاں واقعی کوئی مال لے جا رہا ہے؟"),
    "boxes_right": ("Is every carton in this picture marked correctly?", "کیا اس تصویر میں ہر کارٹن پر درست نشان ہے؟"),
    "is_product": ("Is this {product}?", "کیا یہ {product} ہے؟"),
}

WORDS: dict[str, tuple[str, str]] = {
    "yes": ("Yes", "ہاں"), "no": ("No", "نہیں"), "unsure": ("Not sure", "معلوم نہیں"),
    "way_in": ("into the warehouse", "گودام کے اندر"), "way_out": ("out of the warehouse", "گودام سے باہر"),
    "way_inside": ("from {from} to {to}", "{from} سے {to}"), "way_near": ("inside {to}", "{to} میں"),
    "somewhere": ("an unmarked place", "بغیر نشان جگہ"), "someone": ("Someone", "کسی"), "a_camera": ("A camera", "ایک کیمرہ"), "system": ("The system", "سسٹم"),
    "unknown_supplier": ("an unknown supplier", "نامعلوم سپلائر"), "no_number": ("without a number", "بغیر نمبر"),
    "offline": ("no picture", "تصویر نہیں آ رہی"), "frozen": ("the picture stands still", "تصویر رکی ہوئی ہے"), "dark": ("too dark", "بہت اندھیرا"),
    "covered": ("something covers the camera", "کیمرے کے آگے کچھ ہے"), "moved": ("the camera was turned", "کیمرے کا رخ بدل گیا"), "clock_wrong": ("its clock is wrong", "اس کی گھڑی غلط ہے"), "ok": ("working", "چل رہا ہے"),
    "in_place": (" in {places}", "، جگہ: {places}"), "usually": (" (usually about {share}%)", " (عموماً تقریباً {share}%)"),
    "short": ("{product}: {n} missing", "{product}: {n} کم"), "extra": ("{product}: {n} too many", "{product}: {n} زیادہ"), "damaged": ("{product}: {n} damaged", "{product}: {n} خراب"),
    "carry": ("carrying", "اٹھا کر لے جانا"), "detector": ("cartons", "کارٹن"), "product_model": ("products", "پراڈکٹ"),
    "owner": ("Owner", "مالک"), "supervisor": ("Supervisor", "سپروائزر"), "worker": ("Worker", "ورکر"), "viewer": ("Viewer", "ناظر"),
    "just_now": ("now", "ابھی"),
    "product": ("the product", "پراڈکٹ"), "supplier": ("the supplier", "سپلائر"), "customer": ("the customer", "گاہک"), "zone": ("the place", "جگہ"), "camera": ("the camera", "کیمرہ"),
    "evidence": ("the recording", "ریکارڈنگ"), "nothing": ("nothing", "خالی"), "on": ("on", "آن"), "off": ("off", "آف"), "anew": ("set anew", "نئے سرے سے مقرر"),
}

ZONES: dict[str, tuple[str, str]] = {
    "gate": ("gate", "گیٹ"), "receiving": ("receiving area", "وصولی کی جگہ"), "storage": ("storage", "اسٹور"), "opening": ("opening table", "کھولنے کی میز"),
    "dispatch": ("loading area", "لوڈنگ کی جگہ"), "office": ("office", "دفتر"), "other": ("other", "دوسری جگہ"),
}

DAYS: dict[int, tuple[str, str]] = {1: ("Mon", "پیر"), 2: ("Tue", "منگل"), 3: ("Wed", "بدھ"), 4: ("Thu", "جمعرات"), 5: ("Fri", "جمعہ"), 6: ("Sat", "ہفتہ"), 7: ("Sun", "اتوار")}

# What was changed in a product, place, camera or setting.
FIELDS: dict[str, tuple[str, str]] = {
    "name": ("name", "نام"), "brand": ("brand", "برانڈ"), "category": ("group", "قسم"), "pieces_per_carton": ("pieces in a carton", "کارٹن میں پیس"), "label_cartons": ("label every carton", "ہر کارٹن پر لیبل"),
    "low_stock_pieces": ("tell me below", "کم ہونے کی حد"), "sale_price_paisa": ("selling price", "قیمت فروخت"), "home_zone_id": ("usual place", "عام جگہ"), "active": ("in use", "استعمال میں"),
    "phone": ("phone", "فون"), "tax_no": ("tax number", "ٹیکس نمبر"), "address": ("address", "پتہ"), "kind": ("kind", "نوعیت"), "floor": ("shape on the plan", "نقشے پر شکل"), "place_tag": ("sign number", "نشان نمبر"),
    "main_url": ("address of the full picture", "بڑی تصویر کا پتہ"), "sub_url": ("address of the small picture", "چھوٹی تصویر کا پتہ"), "is_gate": ("watches the gate", "گیٹ دیکھتا ہے"), "enabled": ("watching", "نگرانی"),
    "gate_line": ("line at the door", "دروازے کی لکیر"), "floor_points": ("tie to the floor plan", "نقشے سے جوڑ"), "read_tags": ("reads labels on the shelf", "شیلف کے لیبل پڑھتا ہے"), "zones": ("places in the picture", "تصویر میں جگہیں"), "view": ("the right view", "درست منظر"),
    "timezone": ("time zone", "ٹائم زون"), "language": ("language", "زبان"), "work_start": ("opens at", "کھلنے کا وقت"), "work_end": ("closes at", "بند ہونے کا وقت"), "work_days": ("working days", "کام کے دن"), "settings": ("options", "اختیارات"),
    "questions_per_day": ("questions a day", "روزانہ سوال"), "grace_minutes": ("minutes a record may be late", "اندراج میں تاخیر کے منٹ"), "learning": ("learning", "سیکھنا"), "summary": ("daily summary", "روزانہ خلاصہ"), "whatsapp_pictures": ("pictures by WhatsApp", "واٹس ایپ پر تصویریں"), "recorder": ("recorder", "ریکارڈر"),
    "channel": ("channel", "چینل"), "keep": ("kept for good", "ہمیشہ محفوظ"), "barcode": ("barcode", "بارکوڈ"), "bill_name": ("name on bills", "بل پر لکھا نام"),
}

# Why a bill needs a person. Codes come from wi.documents.parse.
BILL_REASONS: dict[str, tuple[str, str]] = {
    "supplier_unknown": ("the supplier is not known yet", "سپلائر ابھی معلوم نہیں"),
    "number_missing": ("the bill number could not be read", "بل نمبر پڑھا نہیں گیا"),
    "date_missing": ("the date could not be read", "تاریخ پڑھی نہیں گئی"),
    "product_unknown": ("{n:product is|products are} new", "{n} پراڈکٹ نئے ہیں"),
    "quantity_missing": ("{n:quantity|quantities} could not be read", "{n} تعداد پڑھی نہیں گئی"),
    "unit_unknown": ("in {n:line|lines} it is not clear if cartons or pieces are meant", "{n} لائنوں میں واضح نہیں کہ کارٹن ہیں یا پیس"),
    "no_lines": ("the products could not be read", "پراڈکٹ پڑھے نہیں گئے"),
    "line_sum": ("in {n:line|lines}, quantity × rate is not the amount", "{n} لائنوں میں تعداد × ریٹ رقم کے برابر نہیں"),
    "total_sum": ("the lines add up to {found}, the bill says {written}", "لائنوں کا جمع {found} ہے، بل پر {written} لکھا ہے"),
    "total_missing": ("the total could not be read", "کل رقم پڑھی نہیں گئی"),
    "hard_to_read": ("the picture is hard to read", "تصویر صاف نہیں"),
    "all_good": ("everything adds up", "سب حساب ٹھیک ہے"),
}

# What the learning did and why, for the owner. Codes come from wi.learning. {task} is the thing learned.
LEARNING: dict[str, tuple[str, str]] = {
    "waiting_for_answers": ("Collecting answers: {new} new ones so far, {needed} are needed for the next lesson.", "جواب جمع ہو رہے ہیں: ابھی {new} نئے ہیں، اگلے سبق کے لیے {needed} چاہییں۔"),
    "one_sided": ("There are {yes} “yes” and {no} “no” answers. It needs at least 8 of each to learn the difference.", "{yes} “ہاں” اور {no} “نہیں” جواب ہیں۔ فرق سیکھنے کے لیے دونوں کے کم از کم 8 چاہییں۔"),
    "no_training_packages": ("The training program is not installed on this computer, so carton recognition stays as it is.", "اس کمپیوٹر پر ٹریننگ پروگرام موجود نہیں، اس لیے کارٹن کی پہچان ویسی ہی رہے گی۔"),
    "too_few": ("A new version was made, but there were too few answers to test it. The present one stays.", "نیا ورژن بنا، مگر جانچنے کے لیے جواب کم تھے۔ موجودہ ورژن ہی رہے گا۔"),
    "not_better": ("A new version was tested on answers it had never seen. It was not better, so the present one stays.", "نئے ورژن کو ان جوابوں پر جانچا گیا جو اس نے نہیں دیکھے تھے۔ وہ بہتر نہیں تھا، اس لیے موجودہ ورژن رہے گا۔"),
    "too_small": ("A new version was only a little better. That is not worth a change.", "نیا ورژن بہت تھوڑا بہتر تھا۔ اس کے لیے تبدیلی ضروری نہیں۔"),
    "maybe_luck": ("A new version looked better, but it could have been luck. The present one stays until there is proof.", "نیا ورژن بہتر لگا، مگر یہ اتفاق ہو سکتا ہے۔ ثبوت تک موجودہ ورژن رہے گا۔"),
    "worse_camera": ("A new version was better overall but clearly worse on one camera, so it was not used.", "نیا ورژن مجموعی طور پر بہتر تھا مگر ایک کیمرے پر کمزور، اس لیے استعمال نہیں ہوا۔"),
    "forgets": ("A new version had forgotten things it knew before, so it was not used.", "نیا ورژن پہلے کی سیکھی باتیں بھول گیا تھا، اس لیے استعمال نہیں ہوا۔"),
    "better": ("A new version passed the test.", "نیا ورژن امتحان میں پاس ہو گیا۔"),
    "confirmed": ("The new version also did well in daily work and is now in use.", "نیا ورژن روز کے کام میں بھی ٹھیک رہا اور اب استعمال میں ہے۔"),
    "worse_in_practice": ("The new version did worse in daily work and was put aside.", "نیا ورژن روز کے کام میں کمزور رہا اور الگ کر دیا گیا۔"),
    "earlier_better": ("The version used before would have done better lately, so it is back in use.", "پہلے والا ورژن حال ہی میں بہتر رہتا، اس لیے وہ واپس لگا دیا گیا۔"),
    "may_decide_more": ("Your answers prove that it is right often enough to decide more cases alone.", "آپ کے جوابوں سے ثابت ہے کہ یہ زیادہ معاملات خود درست طے کر سکتا ہے۔"),
    "must_ask_more": ("Lately it was wrong too often, so it asks more questions again.", "حال ہی میں غلطیاں زیادہ ہوئیں، اس لیے یہ پھر زیادہ سوال پوچھے گا۔"),
    "by_owner": ("A person went back to an earlier version.", "کسی نے پہلے والا ورژن واپس لگایا۔"),
}

# Lines of the daily report and short facts in answers.
REPORT: dict[str, tuple[str, str]] = {
    "day_title": ("{site}, {day}", "{site}، {day}"),
    "in_line": ("Came in: {cartons} in {deliveries:delivery|deliveries}", "آیا: {deliveries} ڈیلیوری میں {cartons}"),
    "in_none": ("No delivery was recorded", "کوئی ڈیلیوری درج نہیں ہوئی"),
    "out_line": ("Went out: {cartons} in {dispatches:dispatch|dispatches}", "گیا: {dispatches} ڈسپیچ میں {cartons}"),
    "out_none": ("No dispatch was recorded", "کوئی ڈسپیچ درج نہیں ہوا"),
    "seen_line": ("Seen by the cameras at the gate: {in} in, {out} out", "گیٹ پر کیمروں نے دیکھا: {in} اندر، {out} باہر"),
    "unsure_line": ("{n:gate movement is|gate movements are} still waiting for an answer", "گیٹ کی {n} حرکتیں ابھی جواب کی منتظر ہیں"),
    "blind_line": ("The gate was not watched for {n:minute|minutes}", "{n} منٹ گیٹ پر نظر نہیں تھی"),
    "cases_line": ("To check: {n}", "دیکھنے کے لیے: {n}"),
    "cases_none": ("Nothing needs to be checked", "دیکھنے کے لیے کچھ نہیں"),
    "questions_line": ("Questions waiting: {n}", "سوال باقی ہیں: {n}"),
    "opened_line": ("Opened: {cartons}. Taken out: {pieces}", "کھولے گئے: {cartons}۔ نکالے گئے: {pieces}"),
    "stock_line": ("In stock: {pieces}, worth {value}", "اسٹاک میں: {pieces}، مالیت {value}"),
    "stock_line_plain": ("In stock: {pieces}", "اسٹاک میں: {pieces}"),
    "bills_line": ("Bills received: {n}, {total}", "بل آئے: {n}، {total}"),
    "seal_line": ("Record seal {seal}", "ریکارڈ مہر {seal}"),
}

# Short notices on the phone. {case} is the title of a case.
NOTICES: dict[str, tuple[str, str]] = {
    "approve_dispatch": ("Dispatch {code} is waiting for your approval", "ڈسپیچ {code} آپ کی منظوری کا منتظر ہے"),
    "owner_asked": ("{who} asks about dispatch {code}", "{who} ڈسپیچ {code} کے بارے میں پوچھ رہا ہے"),
    "verify_delivery": ("Delivery {code} is counted. Please approve it", "ڈیلیوری {code} گن لی گئی۔ منظوری دیں"),
    "questions": ("{n:short question is|short questions are} waiting", "{n} چھوٹے سوال باقی ہیں"),
    "counts": ("Please count {n:thing|things} today", "آج {n} چیزیں گن لیں"),
    "summary": ("The day in short", "دن کا خلاصہ"),
    "low_stock": ("{n:product is|products are} running low", "{n} پراڈکٹ کم ہو رہے ہیں"),
    "disk": ("Only {n} GB are free on the warehouse computer. The video there will become shorter", "گودام کے کمپیوٹر پر صرف {n} GB جگہ باقی ہے۔ وہاں کی ویڈیو کم وقت کی رہ جائے گی"),
    "test": ("Notices work on this phone", "اس فون پر اطلاع آ رہی ہے"),
}

# Messages on WhatsApp.
WHATSAPP: dict[str, tuple[str, str]] = {
    "is_movement": ("Is somebody really carrying goods here?", "کیا یہاں واقعی کوئی مال لے جا رہا ہے؟"),
    "waiting": ("{n} more waiting", "{n} اور باقی"),
    "saved": ("Saved: {answer}", "محفوظ: {answer}"),
    "problem": ("This question was already answered or is no longer needed.", "اس سوال کا جواب آ چکا ہے یا اب ضرورت نہیں۔"),
    "no_more": ("No more questions for now. Thank you!", "فی الحال کوئی اور سوال نہیں۔ شکریہ!"),
    "only_text": ("Please write your question, or send a bill as a picture or PDF.", "اپنا سوال لکھیں، یا بل کی تصویر یا PDF بھیجیں۔"),
    "wrong_file": ("I can only read pictures (JPG, PNG) and PDF files up to 25 MB.", "میں صرف تصویر (JPG، PNG) اور 25 MB تک کی PDF پڑھ سکتا ہوں۔"),
    "known_file": ("This file is already here: bill {code}", "یہ فائل پہلے سے موجود ہے: بل {code}"),
    "not_a_bill": ("I kept the file, but it does not look like a bill.", "فائل محفوظ ہے، مگر یہ بل نہیں لگتا۔"),
    "unreadable": ("I could not read this file. A straight, bright photo works best.", "یہ فائل پڑھی نہیں جا سکی۔ سیدھی اور روشن تصویر بہتر رہے گی۔"),
}


class _Gaps(dict[str, Any]):
    def __missing__(self, key: str) -> str:
        return "–"


def isolated(text: Any, lang: str) -> str:
    """Codes, amounts and English names keep their own direction inside an Urdu sentence."""
    return f"\u2068{text}\u2069" if lang == "ur" else str(text)


class _Counting(string.Formatter):
    """{n:bill|bills} becomes "1 bill" or "3 bills"."""

    def format_field(self, value: Any, format_spec: str) -> str:
        if "|" not in format_spec:
            return super().format_field(value, format_spec)
        one, many = format_spec.split("|")
        return f"{value} {one if value == '1' else many}"


def fill(pair: tuple[str, str], lang: str, values: Mapping[str, Any] | None = None) -> str:
    text = pair[1] if lang == "ur" else pair[0]
    return _Counting().vformat(text, (), _Gaps({k: isolated(v, lang) for k, v in (values or {}).items() if v is not None and v != ""}))


def word(key: str, lang: str, **values: Any) -> str:
    return fill(WORDS[key], lang, values) if key in WORDS else key


def cartons(n: int | None, lang: str) -> str:
    return f"{n or 0:,} کارٹن" if lang == "ur" else f"{n} carton" if n == 1 else f"{n or 0:,} cartons"


def pieces(n: int | None, lang: str) -> str:
    return f"{n or 0:,} پیس" if lang == "ur" else f"{n} piece" if n == 1 else f"{n or 0:,} pieces"


def people(n: int, lang: str) -> str:
    return f"{n} لوگ" if lang == "ur" and n != 1 else "ایک شخص" if lang == "ur" else "1 person" if n == 1 else f"{n} people"


def parse_time(at: dt.datetime | str) -> dt.datetime:
    return dt.datetime.fromisoformat(at) if isinstance(at, str) else at


def clock_text(at: dt.datetime | str, zone: str, day: bool = True) -> str:
    """24/12/2026, 2:05 pm"""
    here = parse_time(at).astimezone(ZoneInfo(zone))
    hour = f"{here.hour % 12 or 12}:{here:%M} {'am' if here.hour < 12 else 'pm'}"
    return f"{here:%d/%m/%Y}, {hour}" if day else hour


def span_text(first: dt.datetime | str, last: dt.datetime | str, zone: str) -> str:
    a, b = clock_text(first, zone), clock_text(last, zone)
    if a == b:
        return a
    return f"{a} – {b.split(', ')[1]}" if a[:10] == b[:10] else f"{a} – {b}"


__all__ = ["BILL_REASONS", "CASES", "CHOICES", "DAYS", "EVENTS", "FIELDS", "LEARNING", "NOTICES", "OUTCOMES", "QUESTIONS", "REPORT", "WHATSAPP", "WORDS", "ZONES", "cartons", "clock_text", "fill", "isolated", "people", "pieces", "rupees", "span_text", "word"]
