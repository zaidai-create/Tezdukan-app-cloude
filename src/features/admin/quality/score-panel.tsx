import { Award, MessageSquareShare } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { ScoreRing, ScoreRows } from "@/features/shop-report/components/service-score";
import { weakestPart } from "@/features/shop-report/score";
import { bandTone } from "@/features/shop-report/score-card";
import { whatsappHref } from "@/lib/contact";
import { type AdminAccess, hasDesk } from "../access";
import type { T } from "../shops/fields";
import { contactPill } from "../ui/contact";
import { Panel } from "../ui/panel";
import { getScorecard } from "./data";

/** How this dukan served in the last thirty days, and a message to it with the same numbers. */
export async function ScorePanel({
  t,
  access,
  shop,
}: {
  t: T;
  access: AdminAccess;
  shop: { id: string; name: string; phone: string | null; whatsapp: string | null };
}) {
  if (!hasDesk(access, "people", "orders", "support", "crm")) return null;
  const [card, own] = await Promise.all([
    getScorecard(shop.id),
    getTranslations("shopReport.score"),
  ]);
  const { now, before, rule } = card;
  const all = (
    <Link
      href="/admin/quality"
      className="inline-flex h-10 items-center rounded-full px-3 text-sm font-semibold text-primary-strong transition-colors hover:bg-glass-hover"
    >
      {t("quality.allDukans")}
    </Link>
  );
  if (!now) {
    return (
      <Panel icon={Award} colour="green" title={t("quality.panel")} action={all}>
        <p className="text-base text-muted">{t("quality.noOrders")}</p>
      </Panel>
    );
  }
  const weakest = weakestPart(now);
  const chat =
    now.score === null
      ? null
      : whatsappHref(
          shop.whatsapp ?? shop.phone,
          [
            t("quality.message", { name: shop.name, score: now.score }),
            weakest ? own(`tips.${weakest}`) : t("quality.messageGood"),
          ].join("\n"),
        );
  return (
    <Panel
      icon={Award}
      colour="green"
      title={t("quality.panel")}
      hint={t("quality.panelHint")}
      action={all}
    >
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div className="flex shrink-0 items-center gap-4 md:w-40 md:flex-col md:text-center">
          <ScoreRing
            score={now.score}
            band={now.band}
            label={now.score === null ? own("bands.few") : own("outOf", { score: now.score })}
            className="size-24 lg:size-28"
          />
          <div className="flex min-w-0 flex-col gap-1.5 md:items-center">
            <StatusBadge tone={bandTone[now.band]} className="self-start md:self-center">
              {t(`quality.bands.${now.band}`)}
            </StatusBadge>
            <span className="num text-sm text-muted">
              {now.score === null
                ? own("fewHint", { count: rule.least_orders })
                : before?.score != null
                  ? t("quality.before", { score: before.score })
                  : null}
            </span>
            {card.closings > 0 ? (
              <span className="num text-sm text-danger-ink">
                {t("quality.closings", { count: card.closings })}
              </span>
            ) : null}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <ScoreRows score={now} rule={rule} />
          {chat ? (
            <a
              href={chat}
              target="_blank"
              rel="noopener noreferrer"
              className={`${contactPill} mt-5`}
            >
              <MessageSquareShare aria-hidden strokeWidth={1.75} />
              {t("quality.send")}
            </a>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
