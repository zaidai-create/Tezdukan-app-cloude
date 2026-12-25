import { cn } from "cn";
import { Handshake } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { myDuesSchema } from "./schemas";

/**
 * The dukan's book with TezDukan: what it owes in commission, what TezDukan owes it for
 * coupons, and what has been paid. Shown only once there is a rate or a balance, so a dukan
 * that pays nothing is not asked to wonder about it.
 */
export async function DuesCard({ shopId }: { shopId: string }) {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_dues", { p_shop_id: shopId, p_limit: 8 });
  // Staff without the right to see the dukan's settings simply do not get this card.
  const dues = error ? null : myDuesSchema.safeParse(data);
  if (!dues?.success) return null;
  const { rate_bps: rate, balance_paisa: balance, rows } = dues.data;
  if (rate === 0 && balance === 0 && rows.length === 0) return null;
  const t = await getTranslations("shopReport.dues");
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
          <Handshake aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold text-ink">{t("title")}</h2>
          <p className="num text-sm text-muted">{t("rate", { percent: rate / 100 })}</p>
        </div>
        <div className="text-end">
          <p className="text-sm text-muted">
            {balance > 0 ? t("youOwe") : balance < 0 ? t("weOwe") : t("settled")}
          </p>
          <p
            className={cn(
              "num font-heading text-xl font-bold",
              balance > 0 ? "text-awning-ink" : "text-primary-strong",
            )}
          >
            {formatRs(Math.abs(balance))}
          </p>
        </div>
      </div>
      {rows.length > 0 ? (
        <ul className="divide-y divide-border/70 border-t border-border/70">
          {rows.map((row) => (
            <li
              key={row.id}
              className={cn("flex items-center gap-3 py-2.5 text-sm", row.voided && "opacity-60")}
            >
              <div className="min-w-0 flex-1">
                <p className={cn("font-semibold text-ink", row.voided && "line-through")}>
                  {t(`kind.${row.kind}`)}
                  {row.order_number ? <bdi className="num">{` · ${row.order_number}`}</bdi> : null}
                </p>
                <p className="num text-muted">{formatDate(`${row.happened_on}T12:00:00+05:00`)}</p>
              </div>
              <p
                className={cn(
                  "num font-semibold",
                  row.amount_paisa > 0 ? "text-awning-ink" : "text-primary-strong",
                )}
              >
                {`${row.amount_paisa > 0 ? "+" : "−"} ${formatRs(Math.abs(row.amount_paisa))}`}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
