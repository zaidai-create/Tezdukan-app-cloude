import { z } from "zod";

/**
 * The lock of the control panel as the database sees it (private.panel_state): what this sign-in
 * has to show next. The password comes first, then the PIN.
 */
export const lockSteps = [
  "none",
  "open",
  "ended",
  "too_many",
  "hours",
  "password",
  "no_password",
  "new_pin",
  "pin",
] as const;
export type LockStep = (typeof lockSteps)[number];

export const lockStateSchema = z.object({
  step: z.enum(lockSteps),
  has_pin: z.boolean().default(false),
  now: z.string().nullish(),
  open_until: z.string().nullish(),
  /** The PIN was typed in the last few minutes. */
  fresh: z.boolean().default(false),
  locked_until: z.string().nullish(),
  lock_minutes: z.number().default(15),
  password_hours: z.number().default(12),
  hours_from: z.string().nullish(),
});
export type LockState = z.infer<typeof lockStateSchema>;

export const lockAnswerSchema = lockStateSchema.extend({
  ok: z.boolean(),
  error: z
    .enum([
      ...lockSteps,
      "wrong_password",
      "wrong_pin",
      "wrong_code",
      "weak_pin",
      "same_pin",
      "device_waiting",
      "device_refused",
    ])
    .nullish(),
  left: z.number().nullish(),
  /** The paper code, shown once after a new PIN. */
  code: z.string().nullish(),
});
export type LockAnswer = z.infer<typeof lockAnswerSchema>;

/** Milliseconds from `now` to `until`, both by the clock of the database. */
export const lockWait = (
  state: Pick<LockState, "now">,
  until: string | null | undefined,
): number => (until && state.now ? Math.max(0, Date.parse(until) - Date.parse(state.now)) : 0);

export const LOCK_PATH = "/admin/lock";
export const lockHref = (next: string): string =>
  next === "/admin" || next.startsWith(LOCK_PATH)
    ? LOCK_PATH
    : `${LOCK_PATH}?${new URLSearchParams({ next })}`;

/** Where to go once the panel is open: only somewhere inside it. */
export const insidePanel = (path: string): string =>
  (path === "/admin" || /^\/admin[/?]/.test(path)) && !path.startsWith(LOCK_PATH) ? path : "/admin";

/**
 * The PINs everybody tries first: 1111, 1212, 1122, 1221, a run like 3456, a year, the middle
 * row of the pad. Said at once instead of after typing it twice; `private.weak_pin()` in the
 * database decides, and also knows the end of the person's own number.
 */
export const easyPin = (pin: string): boolean =>
  /^(\d)\1{3}$|^(\d\d)\2$|^(\d)\3(\d)\4$|^(\d)(\d)\6\5$|^(19|20)/.test(pin) ||
  "01234567890".includes(pin) ||
  "09876543210".includes(pin) ||
  pin === "2580" ||
  pin === "0852";
