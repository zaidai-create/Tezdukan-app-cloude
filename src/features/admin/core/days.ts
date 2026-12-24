import { TIME_ZONE, formatDate } from "@/lib/format";
import type { Column } from "../ui/charts";
import { daysIn, gather, type Grain, grainOf } from "./period";

const noon = (day: string) => new Date(`${day}T12:00:00+05:00`);
const dayNumber = (day: string) => String(Number(day.slice(8, 10)));

type Reading = { values: number[]; texts: string[] };

const inWords = (locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale === "ur" ? "ur-PK" : "en-PK", { ...options, timeZone: TIME_ZONE });

/**
 * One column per day for a chart: "Thu · 24/12/2026" in the bubble, the day of the month under
 * every `every`th column, counted back from the last one.
 */
export function dayColumns<Row extends { day: string }>(
  rows: readonly Row[],
  locale: string,
  every: number,
  read: (row: Row) => Reading,
): Column[] {
  const weekday = inWords(locale, { weekday: "short" });
  return rows.map((row, index) => ({
    key: row.day,
    label: `${weekday.format(noon(row.day))} · ${formatDate(noon(row.day))}`,
    tick: (rows.length - 1 - index) % every === 0 ? dayNumber(row.day) : "",
    ...read(row),
  }));
}

/** Labels that fit under a chart on a phone. */
const TICKS = 8;

/**
 * A chart of any stretch of days: a column for each day, or for each week or month when there
 * are too many of them. `read` gets the days of one column and adds them up.
 */
export function stretchColumns<Row extends { day: string }>(
  rows: readonly Row[],
  locale: string,
  read: (rows: Row[]) => Reading,
): { grain: Grain; columns: Column[] } {
  const [first, last] = [rows.at(0), rows.at(-1)];
  if (!first || !last) return { grain: "day", columns: [] };
  const grain = grainOf(daysIn({ from: first.day, to: last.day }));
  const every = (count: number) => Math.max(1, Math.ceil(count / TICKS));
  if (grain === "day") {
    return { grain, columns: dayColumns(rows, locale, every(rows.length), (row) => read([row])) };
  }
  const groups = gather(rows, grain);
  const [short, long] = [
    inWords(locale, { month: "short" }),
    inWords(locale, { month: "long", year: "numeric" }),
  ];
  return {
    grain,
    columns: groups.map((group, index) => ({
      key: group.from,
      label:
        grain === "month"
          ? long.format(noon(group.from))
          : `${formatDate(noon(group.from))} – ${formatDate(noon(group.to))}`,
      tick:
        (groups.length - 1 - index) % every(groups.length) !== 0
          ? ""
          : grain === "month"
            ? short.format(noon(group.from))
            : `${dayNumber(group.from)} ${short.format(noon(group.from))}`,
      ...read(group.rows),
    })),
  };
}
