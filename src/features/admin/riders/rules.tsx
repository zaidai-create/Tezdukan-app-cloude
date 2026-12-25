"use client";

import { Banknote, Bike, Route } from "lucide-react";
import { useTranslations } from "next-intl";
import { DraftField, DraftSwitch } from "../settings/draft";
import { IconTile, Panel } from "../ui/panel";

/** Whether TezDukan's own riders work, who sends them, what they earn and may carry. */
export function RiderRules() {
  const t = useTranslations("admin.riders.rules");
  return (
    <>
      <Panel flush>
        <DraftSwitch
          group="riders"
          field="on"
          tile={<IconTile icon={Bike} colour="green" />}
          hintOn={t("on")}
          hintOff={t("off")}
        />
      </Panel>
      <Panel icon={Route} colour="ocean" title={t("work")} hint={t("workHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DraftField group="riders" field="which" />
          <DraftField group="riders" field="assign" />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-glass-line pt-4 sm:grid-cols-3">
          <DraftField group="riders" field="accept_minutes" />
          <DraftField group="riders" field="jobs" />
          <DraftField group="riders" field="reach_m" />
        </div>
      </Panel>
      <Panel icon={Banknote} colour="amber" title={t("money")} hint={t("moneyHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DraftField group="riders" field="pay_paisa" />
          <DraftField group="riders" field="cash_limit_paisa" />
        </div>
      </Panel>
    </>
  );
}
