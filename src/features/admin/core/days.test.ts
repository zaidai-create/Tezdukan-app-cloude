import { describe, expect, it } from "vitest";
import { dayColumns, stretchColumns } from "./days";
import { addDays } from "./period";

const run = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({ day: addDays(from, index), orders: 2 }));
const days = run("2026-12-20", 5);

describe("columns of a daily chart", () => {
  it("names each day and labels some, always the last", () => {
    const columns = dayColumns(days, "en", 2, (row) => ({
      values: [row.orders],
      texts: [String(row.orders)],
    }));
    expect(columns.map((column) => column.tick)).toEqual(["20", "", "22", "", "24"]);
    expect(columns[4]).toMatchObject({ key: "2026-12-24", label: "Thu · 24/12/2026", values: [2] });
  });
});

describe("columns of any stretch", () => {
  const add = (rows: { orders: number }[]) => {
    const sum = rows.reduce((total, row) => total + row.orders, 0);
    return { values: [sum], texts: [String(sum)] };
  };

  it("keeps the days of a month", () => {
    const { grain, columns } = stretchColumns(run("2026-12-01", 24), "en", add);
    expect(grain).toBe("day");
    expect(columns).toHaveLength(24);
    expect(columns.filter((column) => column.tick !== "").map((column) => column.tick)).toEqual([
      "3",
      "6",
      "9",
      "12",
      "15",
      "18",
      "21",
      "24",
    ]);
  });

  it("adds up the weeks of a longer one", () => {
    const { grain, columns } = stretchColumns(run("2026-10-01", 85), "en", add);
    expect(grain).toBe("week");
    // 01/10/2026 is a Thursday, so the first week is cut short.
    expect(columns[0]).toMatchObject({ label: "01/10/2026 – 04/10/2026", values: [8] });
    expect(columns[1]).toMatchObject({ label: "05/10/2026 – 11/10/2026", values: [14] });
    expect(columns.at(-1)?.tick).toBe("21 Dec");
    expect(columns.flatMap((column) => column.values).reduce((a, b) => a + b, 0)).toBe(170);
  });

  it("adds up the months of a year", () => {
    const { grain, columns } = stretchColumns(run("2026-01-01", 358), "en", add);
    expect(grain).toBe("month");
    expect(columns).toHaveLength(12);
    expect(columns[1]).toMatchObject({ label: "February 2026", values: [56] });
    expect(columns.at(-1)?.tick).toBe("Dec");
  });

  it("has nothing to draw without days", () => {
    expect(stretchColumns([], "en", add)).toEqual({ grain: "day", columns: [] });
  });
});
