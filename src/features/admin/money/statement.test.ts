import { describe, expect, it } from "vitest";
import type { DueKind, DueRow } from "@/features/shop-dues/schemas";
import { effectOf } from "./schemas";
import { statementOf } from "./statement";

const row = (day: string, kind: DueKind, amount: number, voided = false): DueRow => ({
  id: crypto.randomUUID(),
  kind,
  amount_paisa: amount,
  base_paisa: null,
  rate_bps: null,
  method: null,
  reference: null,
  note: null,
  happened_on: day,
  created_at: `${day}T10:00:00+05:00`,
  voided,
  customer_order_id: null,
  order_number: null,
});

// Newest first, as the database gives them.
const book = [
  row("2026-12-20", "commission", 7000),
  row("2026-12-15", "payment", -9000, true),
  row("2026-12-10", "payment", -5000),
  row("2026-12-02", "coupon", -1000),
  row("2026-12-01", "commission", 4000),
  row("2026-11-28", "commission", 3000),
];
const balance = 7000 - 5000 - 1000 + 4000 + 3000;

describe("statementOf", () => {
  it("counts back to what stood in the book before the first day", () => {
    const month = statementOf(book, balance, { from: "2026-12-01", to: "2026-12-31" });
    expect(month.opening).toBe(3000);
    expect(month.closing).toBe(balance);
    expect(month.lines.map((line) => line.balance)).toEqual([7000, 6000, 1000, 8000]);
    expect(month.sums).toEqual({
      commission: 11_000,
      coupon: -1000,
      payment: -5000,
      payout: 0,
      rider: 0,
      adjustment: 0,
    });
  });

  it("ends on the last day asked for, not today", () => {
    const first = statementOf(book, balance, { from: "2026-12-01", to: "2026-12-05" });
    expect(first.opening).toBe(3000);
    expect(first.closing).toBe(6000);
    expect(first.lines).toHaveLength(2);
  });

  it("is quiet when nothing happened", () => {
    const quiet = statementOf(book, balance, { from: "2026-12-21", to: "2026-12-24" });
    expect(quiet).toMatchObject({ opening: balance, closing: balance, lines: [] });
  });
});

describe("effectOf", () => {
  it("lowers the balance with a payment and raises it with a payout", () => {
    expect(effectOf({ kind: "payment", amount: 500 })).toBe(-500);
    expect(effectOf({ kind: "payout", amount: 500 })).toBe(500);
    expect(effectOf({ kind: "adjustment", amount: -500 })).toBe(-500);
  });
});
