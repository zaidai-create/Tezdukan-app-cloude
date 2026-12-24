"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { stageIcons } from "./looks";
import type { Leads, LeadStage } from "./schemas";

/**
 * Every stage with how many are in it and what they expect to sell. On the board a tap goes to
 * that column (`onPick`); in the list it shows that stage alone (`hrefs`).
 */
export function StageBar({
  stages,
  marked,
  onPick,
  hrefs,
}: {
  stages: Leads["stages"];
  marked: readonly LeadStage[];
  onPick?: (stage: LeadStage) => void;
  hrefs?: Record<LeadStage, string>;
}) {
  const t = useTranslations("admin");
  const cell =
    "relative flex min-w-40 flex-1 flex-col items-start gap-0.5 px-4 py-3 text-start transition-colors outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:min-w-32 [&:not(:first-child)]:border-s [&:not(:first-child)]:border-glass-line";

  return (
    <nav
      aria-label={t("crm.stagesLabel")}
      className="glass-panel flex max-w-full scrollbar-none overflow-x-auto rounded-xl"
    >
      {stages.map(({ stage, count, expected_paisa }) => {
        const Icon = stageIcons[stage];
        const on = marked.includes(stage);
        const inside = (
          <>
            <span className="flex max-w-full items-center gap-1.5 text-sm font-semibold text-muted">
              <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{t(`options.stage.${stage}`)}</span>
            </span>
            <span className="num font-heading text-2xl font-bold text-ink">
              {formatNumber(count)}
            </span>
            <span className="num max-w-full truncate text-xs text-muted">
              {expected_paisa > 0 ? t("crm.aMonth", { amount: formatRs(expected_paisa) }) : "–"}
            </span>
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-primary transition-opacity duration-200",
                on ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        );
        return hrefs ? (
          <Link
            key={stage}
            href={hrefs[stage]}
            scroll={false}
            aria-current={on ? "page" : undefined}
            className={cn(cell, on && "bg-glass-hover")}
          >
            {inside}
          </Link>
        ) : (
          <button key={stage} type="button" onClick={() => onPick?.(stage)} className={cell}>
            {inside}
          </button>
        );
      })}
    </nav>
  );
}
