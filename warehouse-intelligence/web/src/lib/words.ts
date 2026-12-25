/** Names of states and kinds. The sentences about events and cases come from the server, already in the reader's language. */
import { Ban, Check, CheckCheck, CircleAlert, CircleHelp, Clock, EyeOff, Hourglass, PackageOpen, Truck, X } from "lucide-react";
import type { Icon, Tone } from "../ui/bits.tsx";

export interface Word {
  text: string;
  tone: Tone;
  icon?: Icon;
}
const w = (en: string, tone: Tone = "plain", icon?: Icon): (() => Word) => () => ({ text: en, tone, icon });
const lookup =
  (words: Record<string, () => Word>) =>
  (code: string | null | undefined): Word =>
    (code && words[code]?.()) || { text: code ?? "–", tone: "plain" };

export const deliveryState = lookup({
  open: w("Being counted", "warn", Hourglass),
  counted: w("Counted, not approved yet", "warn", Clock),
  verified: w("In stock", "good", Check),
  cancelled: w("Cancelled", "plain", Ban),
});
export const dispatchState = lookup({
  draft: w("Waits for your approval", "warn", Clock),
  authorised: w("May be loaded", "good", Check),
  loading: w("Being loaded", "warn", Truck),
  closed: w("Left", "good", CheckCheck),
  cancelled: w("Cancelled", "plain", Ban),
});
export const cartonState = lookup({
  arriving: w("Arriving", "warn", Hourglass),
  sealed: w("Closed carton", "good", Check),
  open: w("Open", "warn", PackageOpen),
  empty: w("Empty", "plain"),
  dispatched: w("Left the warehouse", "plain", Truck),
  returned: w("Sent back", "plain", Truck),
  void: w("Not used", "plain", Ban),
});
export const billStatus = lookup({
  check: w("Please check", "warn", CircleHelp),
  waiting_for_goods: w("Goods not here yet", "warn", Hourglass),
  difference: w("Bill and goods differ", "bad", CircleAlert),
  matched: w("Bill and goods match", "good", CheckCheck),
  cancelled: w("Cancelled", "plain", Ban),
});
export const paperState = lookup({
  new: w("Being read", "warn", Hourglass),
  read: w("Read", "good", Check),
  failed: w("Could not be read", "bad", CircleAlert),
  not_invoice: w("Not a bill", "plain", X),
  duplicate: w("Sent twice", "plain", Ban),
});
export const cameraStatus = lookup({
  ok: w("Working", "good", Check),
  offline: w("No picture", "bad", EyeOff),
  frozen: w("Picture stands still", "bad", EyeOff),
  dark: w("Too dark", "warn", EyeOff),
  covered: w("Covered", "bad", EyeOff),
  moved: w("Was turned", "warn", CircleAlert),
  clock_wrong: w("Clock is wrong", "warn", Clock),
});
export const verdict = lookup({
  pending: w("Not checked yet", "warn", CircleHelp),
  auto_yes: w("AI is sure: goods carried", "plain", Check),
  auto_no: w("AI is sure: nothing carried", "plain", X),
  yes: w("Confirmed by a person", "good", CheckCheck),
  no: w("A person said: no", "plain", X),
  unsure: w("Nobody could tell", "plain", CircleHelp),
});
export const matchState = lookup({
  open: w("Being compared", "plain", Hourglass),
  matched: w("Fits a record", "good", Check),
  unmatched: w("No record found", "warn", CircleAlert),
  explained: w("Explained", "good", Check),
  not_needed: w("Needs no record", "plain"),
});

const names =
  (words: Record<string, string>) =>
  (code: string | null | undefined): string =>
    code && words[code] ? words[code] : (code ?? "–");

export const roleName = names({ owner: "Owner", supervisor: "Supervisor", worker: "Worker", viewer: "May only look" });
export const placeKind = names({
  gate: "Gate",
  receiving: "Receiving",
  storage: "Storage",
  opening: "Opening cartons",
  dispatch: "Dispatch",
  office: "Office",
  other: "Other",
});
export const wayName = names({ in: "In", out: "Out", inside: "Inside" });
export const paySort = names({ cash: "Cash", bank: "Bank", cheque: "Cheque", easypaisa: "Easypaisa", jazzcash: "JazzCash", other: "Other" });
export const flowName = names({
  opening: "First count",
  receive: "Received",
  label: "Labelled",
  open: "Opened",
  take: "Taken from cartons",
  dispatch: "Dispatched",
  adjust: "Corrected after a count",
  damage: "Damaged",
  return_in: "Came back from customers",
  return_out: "Sent back to suppliers",
  reverse: "Undone",
});
/** Why the system asks. */
export const askReason = names({
  important: "The answer matters now",
  unsure: "The AI is not sure",
  new_kind: "The AI has not seen this before",
  audit: "A check on the AI",
  asked_by_person: "Asked by a person",
});
