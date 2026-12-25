import { cn } from "cn";
import { ArrowRight, ShoppingBag, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { Ago } from "../ui/ago";
import { ListPanel, ListRow } from "../ui/list";
import { IconTile } from "../ui/panel";
import { OrderTag } from "../ui/tags";
import type { OrderRow } from "./data";

const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[40px_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_72px_120px_136px]";
/** One person's orders beside their details: no need to name the buyer again. */
const narrowColumns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_104px_128px]";

/** Orders, newest first: customer orders and stock orders in the same shape. */
export async function OrderRows({
  rows,
  label,
  footer,
  narrow = false,
}: {
  rows: OrderRow[];
  label: string;
  footer?: ReactNode;
  narrow?: boolean;
}) {
  const t = await getTranslations("admin");
  const wide = !narrow;
  const grid = wide ? columns : narrowColumns;
  return (
    <ListPanel
      label={label}
      columns={grid}
      titles={[
        ...(wide ? [{ label: "" }] : []),
        { label: t("orders.order") },
        ...(wide ? [{ label: t("orders.buyer") }] : []),
        { label: t("orders.seller") },
        ...(wide ? [{ label: t("orders.items"), end: true }] : []),
        { label: t("orders.total"), end: true },
        { label: t("fields.status") },
      ]}
      footer={footer}
    >
      {rows.map((row) => {
        const late = row.stage === "late";
        return (
          <ListRow
            key={`${row.kind}-${row.id}`}
            href={`/admin/orders/${row.kind}/${row.id}`}
            columns={grid}
          >
            {wide ? (
              <span className="hidden lg:block">
                <IconTile
                  icon={row.kind === "customer" ? ShoppingBag : Truck}
                  colour={row.kind === "customer" ? "green" : "amber"}
                />
              </span>
            ) : null}
            <span className="min-w-0">
              <span
                dir="auto"
                className="num block truncate match-parent text-base font-semibold text-ink"
              >
                {row.number}
              </span>
              <span
                className={late ? "text-sm font-semibold text-danger-ink" : "text-sm text-muted"}
              >
                {late ? `${t("orders.late")} · ` : null}
                <Ago value={row.created_at} />
              </span>
            </span>
            <span
              className={cn(
                "order-last col-span-2 flex min-w-0 items-center gap-1.5 text-base text-ink",
                wide ? "lg:order-none lg:col-span-1 lg:block lg:truncate" : "lg:hidden",
              )}
            >
              {wide ? (
                <>
                  <bdi className="truncate">{row.buyer || t("users.noName")}</bdi>
                  <ArrowRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted lg:hidden rtl:-scale-x-100"
                    strokeWidth={1.75}
                  />
                </>
              ) : null}
              <bdi className="truncate lg:hidden">{row.seller ?? "–"}</bdi>
            </span>
            <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
              {row.seller ?? "–"}
            </span>
            {wide ? (
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(row.items_count)}
              </span>
            ) : null}
            <span className="num hidden text-end text-base font-semibold text-ink lg:block">
              {formatRs(row.total_paisa)}
            </span>
            <span className="flex flex-col items-end gap-1 lg:items-start">
              <OrderTag kind={row.kind} status={row.status} />
              <span className="num text-sm font-semibold text-ink lg:hidden">
                {formatRs(row.total_paisa)}
              </span>
            </span>
          </ListRow>
        );
      })}
    </ListPanel>
  );
}
