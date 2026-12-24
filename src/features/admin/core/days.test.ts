import { describe, expect, it } from "vitest";
import { dayColumns } from "./days";

const days = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"].map((day) => ({
  day,
  orders: 2,
}));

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
