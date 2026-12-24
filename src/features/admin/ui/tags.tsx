import { getTranslations } from "next-intl/server";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";

export type OrderKind = "customer" | "b2b";

const orderTone: Record<string, StatusTone> = {
  placed: "warning",
  new: "warning",
  delivered: "success",
  partially_delivered: "success",
  cancelled: "danger",
  rejected: "danger",
  returned: "danger",
};

/** Customer orders and stock orders have their own steps; both read the same here. */
export async function orderStatusWord(kind: OrderKind, status: string): Promise<string> {
  if (kind === "customer") {
    const t = await getTranslations("customerOrders.status");
    return t.has(status as "placed") ? t(status as "placed") : status;
  }
  const t = await getTranslations("ordering.status");
  return t.has(status as "new") ? t(status as "new") : status;
}

export async function OrderTag({ kind, status }: { kind: OrderKind; status: string }) {
  return (
    <StatusBadge tone={orderTone[status] ?? "neutral"}>
      {await orderStatusWord(kind, status)}
    </StatusBadge>
  );
}

const approvalTone: Record<string, StatusTone> = {
  approved: "success",
  pending: "warning",
  suspended: "danger",
  rejected: "neutral",
  draft: "neutral",
};

/** Status of a dukan or distributor: Active, Waiting, Paused, Rejected. */
export async function ApprovalTag({ status }: { status: string }) {
  const t = await getTranslations("admin.status");
  return (
    <StatusBadge tone={approvalTone[status] ?? "neutral"}>
      {t.has(status as "pending") ? t(status as "pending") : status}
    </StatusBadge>
  );
}
