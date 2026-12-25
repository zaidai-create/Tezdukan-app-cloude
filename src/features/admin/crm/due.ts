import { TIME_ZONE } from "@/lib/format";
import { fromLocalMoment, toLocalMoment } from "../core/fields";

/** When something is due, measured in calendar days in Pakistan. */
const dayIn = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const dayNumber = (iso: string | Date) =>
  Date.parse(`${dayIn.format(typeof iso === "string" ? new Date(iso) : iso)}T00:00:00Z`) /
  86_400_000;

export type DueState = "late" | "today" | "coming";

export function dueState(due: string, now: number): DueState {
  const days = dayNumber(due) - dayNumber(new Date(now));
  return days < 0 ? "late" : days === 0 ? "today" : "coming";
}

/** Whole days between now and then: 0 today, 1 tomorrow, -1 yesterday. */
export const daysUntil = (due: string, now: number): number =>
  dayNumber(due) - dayNumber(new Date(now));

/** Eleven in the morning, so many days from now: when a dukandar has a minute. */
export function morningIn(days: number, now: number): string {
  const local = toLocalMoment(new Date(now + days * 86_400_000).toISOString());
  return `${local.slice(0, 10)}T11:00`;
}

/** What "Tomorrow", "In 3 days" and "Next week" mean. */
export const quickDays = [1, 3, 7] as const;
export const momentIn = (days: number, now: number): string =>
  fromLocalMoment(morningIn(days, now)) ?? new Date(now).toISOString();
