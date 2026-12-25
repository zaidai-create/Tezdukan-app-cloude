"use client";

import { Award, Gift, ShieldQuestion, Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { DraftField, DraftSwitch } from "../settings/draft";
import { IconTile, Panel } from "../ui/panel";

/** What a customer may order at once, and from where a dukan counts as good. */
export function QualityRules() {
  const t = useTranslations("admin.quality.rules");
  return (
    <>
      <Panel
        id="limits"
        icon={ShieldQuestion}
        colour="brick"
        title={t("limits")}
        hint={t("limitsHint")}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DraftField group="limits" field="open_orders" />
          <DraftField group="limits" field="cancelled_orders" />
          <DraftField group="limits" field="first_order_paisa" />
          <DraftField group="limits" field="order_paisa" />
        </div>
        <p className="mt-4 border-t border-glass-line pt-3 text-sm text-pretty text-muted">
          {t("limitsNote")}
        </p>
      </Panel>
      <Panel id="gift" icon={Gift} colour="plum" title={t("gift")} hint={t("giftHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DraftField group="limits" field="gift_paisa" />
        </div>
      </Panel>
      <Panel id="score" icon={Award} colour="green" title={t("score")} hint={t("scoreHint")} flush>
        <div className="grid grid-cols-1 gap-4 px-4 pb-4 sm:grid-cols-3 lg:px-5">
          <DraftField group="quality" field="good_score" />
          <DraftField group="quality" field="poor_score" />
          <DraftField group="quality" field="least_orders" />
        </div>
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="quality"
            field="show_dukan"
            tile={<IconTile icon={Smartphone} colour="ocean" size="sm" />}
          />
        </div>
      </Panel>
    </>
  );
}
