import { z } from "zod";

/**
 * One change made from the control panel. `kind` picks the rule in the database
 * (private.run_change), `target` says what to change and `patch` the new values. The database
 * checks the desk and every value again; nothing here is trusted.
 */
export const changeKinds = [
  "setting",
  "entity",
  "text",
  "status",
  "block",
  "flag",
  "order",
] as const;
export type ChangeKind = (typeof changeKinds)[number];

export const changeSchema = z.object({
  kind: z.enum(changeKinds),
  target: z.record(z.string().max(40), z.string().max(300).nullable()),
  patch: z.record(z.string().max(60), z.json()),
});
export type Change = z.input<typeof changeSchema>;
export type PatchValue = Change["patch"][string];

/** What can go wrong, in words the panel has a sentence for (messages: admin.errors). */
export const adminErrors = [
  "generic",
  "not_allowed",
  "invalid",
  "already_exists",
  "not_found",
  "reason_required",
  "person_not_found",
  "person_blocked",
  "not_yourself",
  "on_the_team",
  "cannot_undo",
  "already_undone",
  "already_decided",
  "too_old",
  "nothing_to_change",
  "invalid_transition",
  "invalid_status",
  "open_orders",
  "owns_dukan",
  "no_server_key",
  "account_left",
  "rate_limited",
  "over_your_limit",
  "nobody_there",
  "panel_locked",
  "pin_needed",
  "files_for_owners",
  "rider_has_it",
  "rider_not_ready",
  "job_gone",
  "too_much",
  "assistant_off",
] as const;
export type AdminErrorKey = (typeof adminErrors)[number];

export function adminErrorKey(message: string | undefined): AdminErrorKey {
  if (!message) return "generic";
  if (message === "not_authorized") return "not_allowed";
  if (message === "cannot_cancel") return "invalid_transition";
  if (message === "order_not_found") return "not_found";
  if ((adminErrors as readonly string[]).includes(message)) return message as AdminErrorKey;
  if (/^(invalid|unknown)_/.test(message)) return "invalid";
  return "generic";
}

export type AdminFailure = {
  ok: false;
  error: AdminErrorKey;
  /** The column or setting the database refused, when it names one. */
  field: string | null;
};
export type ChangesResult =
  { ok: true; undo: string[]; id: string | null } | (AdminFailure & { undo: string[] });
export type DoneResult = { ok: true } | AdminFailure;
