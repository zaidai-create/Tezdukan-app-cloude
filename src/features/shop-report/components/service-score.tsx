import { cn } from "cn";
import { BellRing, type LucideIcon, PackageCheck, Star, Timer } from "lucide-react";
import { getTranslations } from "next-intl/server";
import {
  type Score,
  type ScoreBand,
  type ScorePart,
  type ScoreRule,
  scoreParts,
  shareOf,
} from "../score";

const icons: Record<ScorePart, LucideIcon> = {
  kept: PackageCheck,
  time: Timer,
  stars: Star,
  answer: BellRing,
};

/** The status colours of the app: green is fine, amber needs a look, red needs a call. */
export const bandInk: Record<ScoreBand, string> = {
  good: "text-primary",
  watch: "text-awning",
  poor: "text-danger",
  few: "text-border-strong",
};

/** The score in a ring that is as full as the score is high. */
export function ScoreRing({
  score,
  band,
  label,
  className,
}: {
  score: number | null;
  band: ScoreBand;
  /** Said to a screen reader, with the number in it. */
  label: string;
  className?: string;
}) {
  const round = 2 * Math.PI * 42;
  return (
    <span className={cn("relative inline-flex shrink-0", className ?? "size-24")}>
      <svg aria-hidden viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          strokeWidth="9"
          className="stroke-ink opacity-10"
        />
        {score === null ? null : (
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${(Math.max(score, 1) / 100) * round} ${round}`}
            className={cn("stroke-current", bandInk[band])}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">
        <span
          aria-hidden
          className="num font-heading text-[1.75em] leading-none font-bold text-ink"
        >
          {score ?? "–"}
        </span>
        <span className="sr-only">{label}</span>
      </span>
    </span>
  );
}

/**
 * The four things a score is made of, each with what was measured. The same rows for the dukan
 * itself and for the team, so both talk about the same numbers.
 */
export async function ScoreRows({ score, rule }: { score: Score; rule: ScoreRule }) {
  const t = await getTranslations("shopReport.score");
  const lost = score.rejected + score.missed + score.dropped;
  const said: Record<ScorePart, string> = {
    kept: t("kept", { done: score.delivered, all: score.delivered + lost }),
    time:
      score.door_minutes === null
        ? t("nothing")
        : t("time", { minutes: score.door_minutes, limit: rule.door_minutes }),
    stars: score.rating === null ? t("noStars") : t("stars", { count: score.ratings }),
    answer:
      score.answer_minutes === null
        ? t("nothing")
        : t("answer", { minutes: score.answer_minutes, limit: rule.answer_minutes }),
  };
  return (
    <ul className="flex flex-col gap-4">
      {scoreParts.map((part) => {
        const share = shareOf(score, part);
        const Icon = icons[part];
        const main =
          part === "stars"
            ? (score.rating?.toFixed(1) ?? "–")
            : share === null
              ? "–"
              : t("percent", { value: Math.round(share * 100) });
        return (
          <li key={part} className="flex items-start gap-3">
            <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" strokeWidth={1.75} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-base font-semibold text-ink">
                  {t(`parts.${part}`)}
                </span>
                <bdi className="num shrink-0 text-base font-semibold text-ink">{main}</bdi>
              </span>
              <span
                aria-hidden
                className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink/10"
              >
                <span
                  className="block h-full rounded-full bg-chart-1"
                  style={{ width: `${share === null ? 0 : Math.max(share * 100, 2)}%` }}
                />
              </span>
              <span className="num mt-1 block text-sm text-pretty text-muted">{said[part]}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
