"use client";

import { cn } from "cn";
import { ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { formatNumber } from "@/lib/format";
import { NothingHere } from "../ui/list";
import { SegmentChoice } from "../ui/segments";
import { byDue, readClock } from "./clock";
import { LiveCard } from "./card";
import { type LiveOrder, liveStatuses, type LiveStatus } from "./schemas";

/**
 * Four columns, one per step, the most urgent card on top. On a phone the columns stand under
 * each other and the bar above shows one of them alone.
 */
export function LiveBoard({
  orders,
  now,
  mayMove,
  mayRemind,
}: {
  orders: LiveOrder[];
  now: number;
  mayMove: boolean;
  mayRemind: boolean;
}) {
  const t = useTranslations("admin.live");
  const [only, setOnly] = useState<LiveStatus | "all">("all");
  const columns = liveStatuses.map((status) => {
    const cards = orders.filter((order) => order.status === status).sort(byDue);
    const late = cards.filter((order) => readClock(order, now).state === "late").length;
    return { status, cards, late };
  });

  if (orders.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere icon={ShoppingBag} title={t("empty")} hint={t("emptyHint")} />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SegmentChoice
        label={t("tabs.board")}
        value={only}
        onChange={setOnly}
        className="lg:hidden"
        options={[
          { value: "all" as const, label: `${t("all")} ${formatNumber(orders.length)}` },
          ...columns.map(({ status, cards }) => ({
            value: status,
            label: `${t(`columns.${status}`)} ${formatNumber(cards.length)}`,
          })),
        ]}
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-4 lg:gap-4">
        {columns.map(({ status, cards, late }) => (
          <section
            key={status}
            aria-label={t(`columns.${status}`)}
            className={cn(
              "min-w-0 flex-col gap-2",
              // An empty step is worth a column on a wide screen, not a hole on a phone.
              (only === "all" ? cards.length > 0 : only === status) ? "flex" : "hidden lg:flex",
            )}
          >
            <header className="px-1">
              <h2 className="flex items-baseline gap-2 text-base font-semibold text-ink">
                {t(`columns.${status}`)}
                <span className="num text-sm font-normal text-muted">
                  {formatNumber(cards.length)}
                </span>
                {late > 0 ? (
                  <span className="num ms-auto text-sm font-semibold text-danger-ink">
                    {t("lateCount", { count: late })}
                  </span>
                ) : null}
              </h2>
              <p className="text-sm text-pretty text-muted">{t(`columnHints.${status}`)}</p>
            </header>
            {cards.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border-strong/40 px-4 py-6 text-center text-sm text-muted">
                {t("columnEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((order) => (
                  <LiveCard
                    key={order.id}
                    order={order}
                    now={now}
                    mayMove={mayMove}
                    mayRemind={mayRemind}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
