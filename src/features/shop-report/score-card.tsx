import { Lightbulb } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ScoreRing, ScoreRows } from "./components/service-score";
import { type ScoreBand, type Scorecard, scorecardSchema, weakestPart } from "./score";

export const bandTone = {
  good: "success",
  watch: "warning",
  poor: "danger",
  few: "neutral",
} as const satisfies Record<ScoreBand, "success" | "warning" | "danger" | "neutral">;

/** Null while the team keeps scores to itself, or when this person may not see reports. */
async function getMyScore(shopId: string): Promise<Scorecard | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_shop_score", { p_shop_id: shopId });
  if (error) {
    if (error.message === "not_allowed") return null;
    throw new Error(error.message);
  }
  return scorecardSchema.nullable().parse(data);
}

/** The dukan's own score, as the TezDukan team sees it, and the one thing that would lift it. */
export async function ServiceScoreCard({ shopId }: { shopId: string }) {
  const card = await getMyScore(shopId);
  if (!card?.now) return null;
  const { now, rule } = card;
  const t = await getTranslations("shopReport.score");
  const weakest = weakestPart(now);
  return (
    <section className="flex flex-col gap-5 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <div className="flex items-center gap-4">
        <ScoreRing
          score={now.score}
          band={now.band}
          label={now.score === null ? t("bands.few") : t("outOf", { score: now.score })}
          className="size-20"
        />
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-lg font-bold text-ink">{t("title")}</h2>
          <p className="text-sm text-pretty text-muted">
            {now.score === null ? t("fewHint", { count: rule.least_orders }) : t("hint")}
          </p>
          <StatusBadge tone={bandTone[now.band]} className="mt-2">
            {t(`bands.${now.band}`)}
          </StatusBadge>
        </div>
      </div>
      <ScoreRows score={now} rule={rule} />
      {weakest ? (
        <p className="flex items-start gap-2 rounded-md bg-awning-soft px-3 py-2.5 text-sm font-semibold text-pretty text-awning-ink">
          <Lightbulb aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
          {t(`tips.${weakest}`)}
        </p>
      ) : null}
    </section>
  );
}
