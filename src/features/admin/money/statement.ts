import type { DueKind, DueRow } from "@/features/shop-dues/schemas";

export type StatementLine = DueRow & { balance: number };
export type Statement = {
  /** What stood in the book before the first day. */
  opening: number;
  closing: number;
  /** Oldest first, each with the balance after it. Crossed-out lines are left out. */
  lines: StatementLine[];
  sums: Record<DueKind, number>;
};

/**
 * One stretch of days out of a dukan's book. `rows` is everything from the first day to now,
 * newest first, and `balance` is today's: counting back from it needs no older lines.
 */
export function statementOf(
  rows: readonly DueRow[],
  balance: number,
  { from, to }: { from: string; to: string },
): Statement {
  const counted = rows.filter((row) => !row.voided);
  const sum = (list: readonly DueRow[]) => list.reduce((all, row) => all + row.amount_paisa, 0);
  const inside = counted.filter((row) => row.happened_on >= from && row.happened_on <= to);
  const closing = balance - sum(counted.filter((row) => row.happened_on > to));
  const opening = closing - sum(inside);
  const sums: Statement["sums"] = {
    commission: 0,
    coupon: 0,
    rider: 0,
    payment: 0,
    payout: 0,
    adjustment: 0,
  };
  let running = opening;
  const lines = [...inside].reverse().map((row) => {
    running += row.amount_paisa;
    sums[row.kind] += row.amount_paisa;
    return { ...row, balance: running };
  });
  return { opening, closing, lines, sums };
}
