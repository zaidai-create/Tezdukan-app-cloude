import type { LiveOrder, OrderClock } from "./schemas";

/**
 * calm: more than a third of the time is left · soon: less than that · late: over ·
 * asleep: the dukan is still closed, so the clock has not started.
 */
export type ClockState = "calm" | "soon" | "late" | "asleep";

export type Reading = {
  state: ClockState;
  /** How much of the time is used, 0 to 1. */
  used: number;
  /** Minutes left, or minutes over when late. Never 0: "0 min" says nothing. */
  minutes: number;
};

const MINUTE = 60_000;

export function readClock({ since, due }: Pick<OrderClock, "since" | "due">, now: number): Reading {
  const [from, to] = [Date.parse(since), Date.parse(due)];
  if (now < from) return { state: "asleep", used: 0, minutes: Math.ceil((to - from) / MINUTE) };
  if (now >= to)
    return { state: "late", used: 1, minutes: Math.max(Math.floor((now - to) / MINUTE), 1) };
  const used = to > from ? (now - from) / (to - from) : 1;
  return {
    state: used > 2 / 3 ? "soon" : "calm",
    used,
    minutes: Math.max(Math.ceil((to - now) / MINUTE), 1),
  };
}

/** A long wait in words a person can feel: minutes, then hours, then days. */
export function waitOf(minutes: number): { unit: "minutes" | "hours" | "days"; value: number } {
  if (minutes < 120) return { unit: "minutes", value: minutes };
  if (minutes < 2 * 24 * 60) return { unit: "hours", value: Math.floor(minutes / 60) };
  return { unit: "days", value: Math.floor(minutes / (24 * 60)) };
}

const weight: Record<ClockState, number> = { asleep: 0, calm: 1, soon: 2, late: 3 };

/** The state that needs somebody first: a dukan with one late order is a late dukan. */
export const worstOf = (states: ClockState[]): ClockState =>
  states.reduce<ClockState>(
    (worst, state) => (weight[state] > weight[worst] ? state : worst),
    "asleep",
  );

/** The most urgent first: by when the step should be over. */
export const byDue = (a: LiveOrder, b: LiveOrder): number =>
  Date.parse(a.due) - Date.parse(b.due) || a.number.localeCompare(b.number);
