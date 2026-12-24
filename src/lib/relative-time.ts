const steps = [
  ["seconds", 60, 1],
  ["minutes", 3600, 60],
  ["hours", 86_400, 3600],
  ["days", 604_800, 86_400],
  ["weeks", 2_628_000, 604_800],
  ["months", 31_536_000, 2_628_000],
  ["years", Infinity, 31_536_000],
] as const;

export type RelativeUnit = (typeof steps)[number][0];
export type RelativeTime =
  { side: "now" } | { side: "past" | "future"; unit: RelativeUnit; count: number };

/**
 * How far a moment is from now, in the largest unit that fits. The words come from our own
 * messages: the browser knows Urdu only in Arabic letters, so Roman Urdu got those.
 */
export function relativeTime(value: Date, now: Date): RelativeTime {
  const seconds = Math.round((value.getTime() - now.getTime()) / 1000);
  const away = Math.abs(seconds);
  const [unit, , size] = steps.find(([, below]) => away < below) ?? steps[6];
  const count = Math.round(away / size);
  if (count === 0) return { side: "now" };
  return { side: seconds < 0 ? "past" : "future", unit, count };
}
