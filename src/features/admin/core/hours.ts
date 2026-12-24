import { type Weekday, weekdays } from "@/features/storefront/hours";
import { clockLabel } from "@/lib/platform/schema";

/**
 * A week of opening hours. The database keeps {"mon": [{"open", "close"}], …}: {} is always open,
 * a day with no slots is closed, and closing at or before opening means after midnight. The form
 * holds one line per day ("mon 08:00-13:00 14:00-23:00"), or nothing at all for always open.
 */
export type Slot = { open: string; close: string };
export type WeekHours = Partial<Record<Weekday, Slot[]>>;
export type HoursMode = "always" | "same" | "each";

export const usualSlot: Slot = { open: "09:00", close: "22:00" };
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

const isSlot = (slot: unknown): slot is Slot =>
  typeof slot === "object" &&
  slot !== null &&
  typeof (slot as Slot).open === "string" &&
  typeof (slot as Slot).close === "string";

const writeDay = (day: Weekday, slots: readonly Slot[]) =>
  [day, ...slots.map((slot) => `${slot.open}-${slot.close}`)].join(" ");

export function readDay(line: string | undefined): Slot[] {
  return (line ?? "")
    .split(" ")
    .slice(1)
    .map((part) => {
      const [open = "", close = ""] = part.split("-");
      return { open, close };
    });
}

/** What the database has, as the lines of the form. */
export function hoursToLines(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Object.keys(value).length === 0) return [];
  const week = value as Record<string, unknown>;
  return weekdays.map((day) => {
    const slots = Array.isArray(week[day]) ? week[day].filter(isSlot) : [];
    // A time box cannot show 24:00; midnight says the same.
    return writeDay(
      day,
      slots.map((slot) => ({ ...slot, close: slot.close === "24:00" ? "00:00" : slot.close })),
    );
  });
}

/** Back to what the database keeps; null when a time is missing. */
export function linesToHours(lines: readonly string[]): WeekHours | null {
  const week: WeekHours = {};
  for (const line of lines) {
    const day = weekdays.find((name) => line === name || line.startsWith(`${name} `));
    if (!day) return null;
    const slots = readDay(line);
    if (slots.some((slot) => !clock.test(slot.open) || !clock.test(slot.close))) return null;
    week[day] = slots;
  }
  return week;
}

export const weekOf = (slots: readonly Slot[]) => weekdays.map((day) => writeDay(day, slots));

export const setDay = (lines: readonly string[], day: Weekday, slots: readonly Slot[]) =>
  weekdays.map((name) => {
    if (name === day) return writeDay(day, slots);
    return lines.find((line) => line === name || line.startsWith(`${name} `)) ?? writeDay(name, []);
  });

/** Are the seven days alike? That is how most dukans keep their hours. */
export function modeOf(lines: readonly string[]): HoursMode {
  if (lines.length === 0) return "always";
  return new Set(lines.map((line) => line.slice(3))).size === 1 ? "same" : "each";
}

/** "8 am – 11 pm", or nothing for a closed day. */
export const slotsLabel = (slots: readonly Slot[]) =>
  slots.map((slot) => `${clockLabel(slot.open)} – ${clockLabel(slot.close)}`).join(", ");
