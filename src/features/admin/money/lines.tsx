import { cn } from "cn";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bike,
  type LucideIcon,
  Percent,
  Scale,
  TicketPercent,
} from "lucide-react";
import type { getTranslations } from "next-intl/server";
import type { DueKind, DueRow } from "@/features/shop-dues/schemas";
import { Link } from "@/i18n/navigation";
import { formatRs } from "@/lib/money";
import { dayText } from "../core/period";
import { IconTile, type TileColour } from "../ui/panel";
import { balanceTone } from "./balance";
import { CrossOut } from "./cross-out";
import { isEntryKind, payMethods } from "./schemas";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

const looks: Record<DueKind, { icon: LucideIcon; colour: TileColour }> = {
  commission: { icon: Percent, colour: "green" },
  coupon: { icon: TicketPercent, colour: "plum" },
  rider: { icon: Bike, colour: "ocean" },
  payment: { icon: ArrowDownLeft, colour: "teal" },
  payout: { icon: ArrowUpRight, colour: "ocean" },
  adjustment: { icon: Scale, colour: "brick" },
};

/** What a line is about, beside its kind: the way it was paid, the coupon's code, the reason. */
export function notesOf(t: T, row: DueRow): string[] {
  const method = payMethods.find((item) => item === row.method);
  const share =
    row.kind === "commission" && row.rate_bps !== null && row.base_paisa !== null
      ? t("money.lines.share", { percent: row.rate_bps / 100, base: formatRs(row.base_paisa) })
      : null;
  return [method ? t(`orders.pay.${method}`) : null, row.reference, share, row.note].filter(
    (part): part is string => typeof part === "string" && part !== "",
  );
}

export function LineNotes({ notes, className }: { notes: string[]; className?: string }) {
  if (notes.length === 0) return null;
  return (
    <span className={cn("num block text-sm break-words", className)}>
      {notes.map((note, index) => (
        <span key={`${index}-${note}`}>
          {index > 0 ? " · " : null}
          <bdi>{note}</bdi>
        </span>
      ))}
    </span>
  );
}

/** "+ Rs 70" makes the dukan owe more, "− Rs 5,000" less. */
export function LineAmount({ row }: { row: DueRow }) {
  return (
    <span
      className={cn(
        "num text-base font-semibold whitespace-nowrap",
        row.voided ? "text-muted line-through" : balanceTone(row.amount_paisa),
      )}
    >
      {/* A sign and a figure read left to right in every language. */}
      <bdi dir="ltr">
        {`${row.amount_paisa > 0 ? "+" : "−"} ${formatRs(Math.abs(row.amount_paisa))}`}
      </bdi>
    </span>
  );
}

/** The book of one dukan, the newest line first. */
export function BookLines({ t, rows }: { t: T; rows: DueRow[] }) {
  return (
    <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
      {rows.map((row) => (
        <li key={row.id} className="flex min-h-16 items-center gap-3 px-4 py-3 lg:px-5">
          <span className={cn(row.voided && "opacity-50")}>
            <IconTile {...looks[row.kind]} size="sm" />
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "text-base font-semibold text-ink",
                row.voided && "text-muted line-through",
              )}
            >
              {t(`money.lines.${row.kind}`)}
              {row.customer_order_id && row.order_number ? (
                <>
                  {" · "}
                  <Link
                    href={`/admin/orders/customer/${row.customer_order_id}`}
                    className="num text-primary-strong hover:underline"
                  >
                    <bdi>{row.order_number}</bdi>
                  </Link>
                </>
              ) : null}
            </p>
            <LineNotes notes={notesOf(t, row)} className="text-ink/80" />
            <p className="num text-sm text-muted">
              {dayText(row.happened_on)}
              {row.by_name && isEntryKind(row.kind) ? (
                <>
                  {" · "}
                  <bdi>{row.by_name}</bdi>
                </>
              ) : null}
              {row.voided ? ` · ${t("money.lines.crossedOut")}` : null}
            </p>
          </div>
          <LineAmount row={row} />
          {isEntryKind(row.kind) && !row.voided ? (
            <CrossOut id={row.id} amount={formatRs(Math.abs(row.amount_paisa))} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
