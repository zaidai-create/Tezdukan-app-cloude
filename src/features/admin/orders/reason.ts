import type { T } from "../shops/fields";

/**
 * Why an order stopped. People write their own words; `no_answer` is written by the database when
 * nobody at the dukan answered in time (private.miss_order).
 */
export const reasonWord = (t: T, reason: string): string =>
  reason === "no_answer" ? t("options.reason.no_answer") : reason;
