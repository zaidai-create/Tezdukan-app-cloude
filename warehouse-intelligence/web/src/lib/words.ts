/** Names of states and kinds. The sentences about events and cases come from the server, already in the reader's language. */
import { Ban, Check, CheckCheck, CircleAlert, CircleHelp, Clock, EyeOff, Hourglass, PackageOpen, Truck, X } from "lucide-react";
import type { Icon, Tone } from "../ui/bits.tsx";
import { t } from "./say.ts";

export interface Word {
  text: string;
  tone: Tone;
  icon?: Icon;
}
const w = (en: string, ur: string, tone: Tone = "plain", icon?: Icon): (() => Word) => () => ({ text: t(en, ur), tone, icon });
const lookup =
  (words: Record<string, () => Word>) =>
  (code: string | null | undefined): Word =>
    (code && words[code]?.()) || { text: code ?? "–", tone: "plain" };

export const deliveryState = lookup({
  open: w("Being counted", "گنتی جاری ہے", "warn", Hourglass),
  counted: w("Counted, not approved yet", "گن لیا، منظوری باقی", "warn", Clock),
  verified: w("In stock", "اسٹاک میں شامل", "good", Check),
  cancelled: w("Cancelled", "منسوخ", "plain", Ban),
});
export const dispatchState = lookup({
  draft: w("Waits for your approval", "منظوری کا انتظار", "warn", Clock),
  authorised: w("May be loaded", "لوڈ کر سکتے ہیں", "good", Check),
  loading: w("Being loaded", "لوڈ ہو رہا ہے", "warn", Truck),
  closed: w("Left", "روانہ", "good", CheckCheck),
  cancelled: w("Cancelled", "منسوخ", "plain", Ban),
});
export const cartonState = lookup({
  arriving: w("Arriving", "پہنچ رہا ہے", "warn", Hourglass),
  sealed: w("Closed carton", "بند کارٹن", "good", Check),
  open: w("Open", "کھلا ہوا", "warn", PackageOpen),
  empty: w("Empty", "خالی", "plain"),
  dispatched: w("Left the warehouse", "گودام سے جا چکا", "plain", Truck),
  returned: w("Sent back", "واپس بھیجا", "plain", Truck),
  void: w("Not used", "استعمال نہیں", "plain", Ban),
});
export const billStatus = lookup({
  check: w("Please check", "چیک کریں", "warn", CircleHelp),
  waiting_for_goods: w("Goods not here yet", "مال ابھی نہیں آیا", "warn", Hourglass),
  difference: w("Bill and goods differ", "بل اور مال میں فرق", "bad", CircleAlert),
  matched: w("Bill and goods match", "بل اور مال برابر", "good", CheckCheck),
  cancelled: w("Cancelled", "منسوخ", "plain", Ban),
});
export const paperState = lookup({
  new: w("Being read", "پڑھا جا رہا ہے", "warn", Hourglass),
  read: w("Read", "پڑھ لیا", "good", Check),
  failed: w("Could not be read", "پڑھا نہیں جا سکا", "bad", CircleAlert),
  not_invoice: w("Not a bill", "بل نہیں ہے", "plain", X),
  duplicate: w("Sent twice", "دوبارہ بھیجا گیا", "plain", Ban),
});
export const cameraStatus = lookup({
  ok: w("Working", "چل رہا ہے", "good", Check),
  offline: w("No picture", "تصویر نہیں آ رہی", "bad", EyeOff),
  frozen: w("Picture stands still", "تصویر رکی ہوئی ہے", "bad", EyeOff),
  dark: w("Too dark", "بہت اندھیرا", "warn", EyeOff),
  covered: w("Covered", "ڈھکا ہوا", "bad", EyeOff),
  moved: w("Was turned", "کیمرا ہل گیا", "warn", CircleAlert),
  clock_wrong: w("Clock is wrong", "گھڑی غلط ہے", "warn", Clock),
});
export const verdict = lookup({
  pending: w("Not checked yet", "ابھی چیک نہیں ہوا", "warn", CircleHelp),
  auto_yes: w("AI is sure: goods carried", "اے آئی کو یقین: مال اٹھایا", "plain", Check),
  auto_no: w("AI is sure: nothing carried", "اے آئی کو یقین: کچھ نہیں اٹھایا", "plain", X),
  yes: w("Confirmed by a person", "انسان نے تصدیق کی", "good", CheckCheck),
  no: w("A person said: no", "انسان نے کہا: نہیں", "plain", X),
  unsure: w("Nobody could tell", "پتہ نہیں چلا", "plain", CircleHelp),
});
export const matchState = lookup({
  open: w("Being compared", "ملایا جا رہا ہے", "plain", Hourglass),
  matched: w("Fits a record", "ریکارڈ سے ملتا ہے", "good", Check),
  unmatched: w("No record found", "ریکارڈ نہیں ملا", "warn", CircleAlert),
  explained: w("Explained", "وضاحت ہو گئی", "good", Check),
  not_needed: w("Needs no record", "ریکارڈ ضروری نہیں", "plain"),
});

const names =
  (words: Record<string, [string, string]>) =>
  (code: string | null | undefined): string =>
    code && words[code] ? t(...words[code]) : (code ?? "–");

export const roleName = names({ owner: ["Owner", "مالک"], supervisor: ["Supervisor", "سپروائزر"], worker: ["Worker", "ورکر"], viewer: ["May only look", "صرف دیکھ سکتا ہے"] });
export const placeKind = names({
  gate: ["Gate", "گیٹ"],
  receiving: ["Receiving", "مال وصولی"],
  storage: ["Storage", "ذخیرہ"],
  opening: ["Opening cartons", "کارٹن کھولنے کی جگہ"],
  dispatch: ["Dispatch", "روانگی"],
  office: ["Office", "دفتر"],
  other: ["Other", "دیگر"],
});
export const wayName = names({ in: ["In", "اندر"], out: ["Out", "باہر"], inside: ["Inside", "اندر ہی"] });
export const paySort = names({ cash: ["Cash", "نقد"], bank: ["Bank", "بینک"], cheque: ["Cheque", "چیک"], easypaisa: ["Easypaisa", "ایزی پیسہ"], jazzcash: ["JazzCash", "جاز کیش"], other: ["Other", "دیگر"] });
export const flowName = names({
  opening: ["First count", "پہلی گنتی"],
  receive: ["Received", "وصول کیا"],
  label: ["Labelled", "لیبل لگایا"],
  open: ["Opened", "کھولا"],
  take: ["Taken from cartons", "کارٹن سے نکالا"],
  dispatch: ["Dispatched", "روانہ کیا"],
  adjust: ["Corrected after a count", "گنتی کے بعد درستی"],
  damage: ["Damaged", "خراب"],
  return_in: ["Came back from customers", "گاہک سے واپس آیا"],
  return_out: ["Sent back to suppliers", "سپلائر کو واپس بھیجا"],
  reverse: ["Undone", "واپس لیا"],
});
/** Why the system asks. */
export const askReason = names({
  important: ["The answer matters now", "جواب ابھی ضروری ہے"],
  unsure: ["The AI is not sure", "اے آئی کو یقین نہیں"],
  new_kind: ["The AI has not seen this before", "اے آئی نے ایسا پہلے نہیں دیکھا"],
  audit: ["A check on the AI", "اے آئی کی جانچ"],
  asked_by_person: ["Asked by a person", "کسی نے پوچھا"],
});
