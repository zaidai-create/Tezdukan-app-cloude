import { describe, expect, it } from "vitest";
import { addDays, dayOf, daysIn, gather, grainOf, monthOf, periodOf, periodQuery } from "./period";

const today = "2026-12-24";

describe("days", () => {
  it("adds and counts days over the end of a month and a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysIn({ from: "2026-12-24", to: "2026-12-24" })).toBe(1);
    expect(daysIn({ from: "2026-02-27", to: "2026-03-01" })).toBe(3);
  });

  it("knows the first and last day of a month", () => {
    expect(monthOf("2026-12-24")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthOf("2026-01-15", -1)).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(monthOf("2026-03-31", -1)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("takes only real days from the address", () => {
    expect(dayOf("2026-12-24")).toBe("2026-12-24");
    expect(dayOf("2026-02-31")).toBeNull();
    expect(dayOf("24/12/2026")).toBeNull();
    expect(dayOf(undefined)).toBeNull();
  });
});

describe("periodOf", () => {
  it("is this month unless said", () => {
    expect(periodOf({}, today)).toEqual({ key: "month", from: "2026-12-01", to: today });
    expect(periodOf({ period: "nonsense" }, today).key).toBe("month");
  });

  it("knows the ready-made ones", () => {
    expect(periodOf({ period: "last" }, today)).toEqual({
      key: "last",
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(daysIn(periodOf({ period: "week" }, today))).toBe(7);
    expect(daysIn(periodOf({ period: "days30" }, today))).toBe(30);
  });

  it("takes picked dates either way round, never past today, never over a year", () => {
    expect(periodOf({ from: "2026-12-10", to: "2026-12-01" }, today)).toEqual({
      key: null,
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(periodOf({ from: "2026-12-20", to: "2027-05-01" }, today).to).toBe(today);
    expect(daysIn(periodOf({ from: "2025-01-01", to: today }, today))).toBe(366);
    // One date alone is not a period.
    expect(periodOf({ from: "2026-12-20" }, today).key).toBe("month");
  });

  it("goes back into the address", () => {
    expect(periodQuery(periodOf({}, today))).toEqual({ period: null, from: null, to: null });
    expect(periodQuery(periodOf({ period: "week" }, today)).period).toBe("week");
    const picked = periodOf({ from: "2026-12-01", to: "2026-12-10" }, today);
    expect(periodQuery(picked)).toEqual({ period: null, from: "2026-12-01", to: "2026-12-10" });
  });
});

describe("gather", () => {
  const days = (from: string, count: number) =>
    Array.from({ length: count }, (_, index) => ({ day: addDays(from, index), n: 1 }));

  it("keeps short stretches by the day and gathers long ones", () => {
    expect(grainOf(31)).toBe("day");
    expect(grainOf(90)).toBe("week");
    expect(grainOf(366)).toBe("month");
  });

  it("starts weeks on Monday and keeps the cut ends honest", () => {
    // 24/12/2026 is a Thursday.
    const weeks = gather(days("2026-12-24", 12), "week");
    expect(weeks.map(({ from, to }) => [from, to])).toEqual([
      ["2026-12-24", "2026-12-27"],
      ["2026-12-28", "2027-01-03"],
      ["2027-01-04", "2027-01-04"],
    ]);
    expect(weeks.reduce((sum, week) => sum + week.rows.length, 0)).toBe(12);
  });

  it("gathers months", () => {
    const months = gather(days("2026-11-29", 5), "month");
    expect(months.map((month) => month.rows.length)).toEqual([2, 3]);
  });
});
