import { TIME_ZONE, formatDate } from "@/lib/format";
import type { Column } from "../ui/charts";

const noon = (day: string) => new Date(`${day}T12:00:00+05:00`);

/**
 * One column per day for a chart: "Thu · 24/12/2026" in the bubble, the day of the month under
 * every `every`th column, counted back from the last one.
 */
export function dayColumns<Row extends { day: string }>(
  rows: readonly Row[],
  locale: string,
  every: number,
  read: (row: Row) => { values: number[]; texts: string[] },
): Column[] {
  const weekday = new Intl.DateTimeFormat(locale === "ur" ? "ur-PK" : "en-PK", {
    weekday: "short",
    timeZone: TIME_ZONE,
  });
  return rows.map((row, index) => ({
    key: row.day,
    label: `${weekday.format(noon(row.day))} · ${formatDate(noon(row.day))}`,
    tick: (rows.length - 1 - index) % every === 0 ? String(Number(row.day.slice(8, 10))) : "",
    ...read(row),
  }));
}
