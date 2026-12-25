import { formatDate } from "@/lib/format";
import { first, type Params } from "./params";

/**
 * The stretch of days a page counts. Days are plain YYYY-MM-DD in Pakistan, so the sums here
 * are calendar sums and never touch the clock: the caller says what today is.
 */
export const periodKeys = ["month", "last", "week", "days30"] as const;
export type PeriodKey = (typeof periodKeys)[number];
export type Period = {
  /** null: dates picked by hand. */
  key: PeriodKey | null;
  from: string;
  to: string;
};

/** What the database counts in one go (private.check_period). */
export const MOST_DAYS = 366;
/** Nothing was sold before this. */
export const FIRST_DAY = "2025-01-01";

/** 24/12/2026 for a plain day of the calendar. */
export const dayText = (day: string): string => formatDate(`${day}T12:00:00+05:00`);

const asUtc = (day: string) => new Date(`${day}T00:00:00Z`);
const asDay = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(day: string, count: number): string {
  const date = asUtc(day);
  date.setUTCDate(date.getUTCDate() + count);
  return asDay(date);
}

/** First and last day of the month `offset` months away from the one `day` is in. */
export function monthOf(day: string, offset = 0): { from: string; to: string } {
  const date = asUtc(day);
  const [year, month] = [date.getUTCFullYear(), date.getUTCMonth() + offset];
  return {
    from: asDay(new Date(Date.UTC(year, month, 1))),
    to: asDay(new Date(Date.UTC(year, month + 1, 0))),
  };
}

/** How many days, both ends counted. */
export const daysIn = ({ from, to }: { from: string; to: string }): number =>
  Math.round((asUtc(to).getTime() - asUtc(from).getTime()) / 86_400_000) + 1;

/** A real day from the address, or null: 2026-02-31 is not one. */
export function dayOf(value: string | string[] | undefined): string | null {
  const wanted = first(value) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wanted)) return null;
  const date = asUtc(wanted);
  return Number.isNaN(date.getTime()) || asDay(date) !== wanted ? null : wanted;
}

const clamp = (day: string, low: string, high: string) =>
  day < low ? low : day > high ? high : day;

/** `?period=last`, or `?from=…&to=…` for dates picked by hand. This month unless said. */
export function periodOf(params: Params, today: string): Period {
  const [from, to] = [dayOf(params.from), dayOf(params.to)];
  if (from && to) {
    const [low, high] = from <= to ? [from, to] : [to, from];
    const last = clamp(high, FIRST_DAY, today);
    return {
      key: null,
      from: clamp(low, addDays(last, 1 - MOST_DAYS), last),
      to: last,
    };
  }
  const wanted = first(params.period);
  const key = periodKeys.find((item) => item === wanted) ?? "month";
  if (key === "last") return { key, ...monthOf(today, -1) };
  if (key === "month") return { key, from: monthOf(today).from, to: today };
  return { key, from: addDays(today, key === "week" ? -6 : -29), to: today };
}

/** The part of the address that says this period; nothing for the usual one. */
export const periodQuery = (period: Period): Record<"period" | "from" | "to", string | null> =>
  period.key === null
    ? { period: null, from: period.from, to: period.to }
    : { period: period.key === "month" ? null : period.key, from: null, to: null };

export type Grain = "day" | "week" | "month";

/** Long stretches are counted by the week or the month: a year has no room for its days. */
export const grainOf = (days: number): Grain =>
  days <= 45 ? "day" : days <= 190 ? "week" : "month";

/**
 * Days gathered into weeks (from Monday) or months, in the order they came. The first and the
 * last group may be cut short by the period: `from` and `to` say which days are really in it.
 */
export function gather<Row extends { day: string }>(
  rows: readonly Row[],
  grain: Grain,
): { from: string; to: string; rows: Row[] }[] {
  const groups: { key: string; from: string; to: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const key =
      grain === "day"
        ? row.day
        : grain === "month"
          ? row.day.slice(0, 7)
          : addDays(row.day, -((asUtc(row.day).getUTCDay() + 6) % 7));
    const last = groups.at(-1);
    if (last?.key === key) {
      last.to = row.day;
      last.rows.push(row);
    } else {
      groups.push({ key, from: row.day, to: row.day, rows: [row] });
    }
  }
  return groups.map(({ from, to, rows: inside }) => ({ from, to, rows: inside }));
}
