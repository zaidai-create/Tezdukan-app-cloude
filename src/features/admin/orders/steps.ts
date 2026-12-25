import type { OrderKind } from "../ui/tags";

/** The way an order goes when nothing is wrong. */
const paths: Record<OrderKind, readonly string[]> = {
  customer: ["placed", "accepted", "packed", "out_for_delivery", "delivered"],
  // The last step of a stock order counts goods and cash, so the rider does it, not the team.
  b2b: ["new", "confirmed", "packed", "dispatched"],
};

/** Where the team can move the order next; null when it is finished or somebody else's turn. */
export function nextStep(kind: OrderKind, status: string): string | null {
  if (kind === "b2b" && status === "picking") return "packed";
  const steps = paths[kind];
  const at = steps.indexOf(status);
  return at < 0 ? null : (steps[at + 1] ?? null);
}

/** What stopping the order is called now: a dukan's new order is refused, later it is cancelled. */
export function stopStep(kind: OrderKind, status: string): "rejected" | "cancelled" | null {
  if (kind === "customer") {
    if (status === "placed") return "rejected";
    return ["accepted", "packed", "out_for_delivery"].includes(status) ? "cancelled" : null;
  }
  return ["new", "confirmed", "picking", "packed", "dispatched"].includes(status)
    ? "cancelled"
    : null;
}
