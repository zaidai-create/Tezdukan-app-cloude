"use client";

import { Clock3, Eye, Phone, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { DraftField, DraftSwitch } from "../settings/draft";
import { IconTile, Panel } from "../ui/panel";

/** How fast the team answers, who gets which chat, and when one closes. */
export function CareRules() {
  const t = useTranslations("admin.support.rules");
  return (
    <>
      <Panel id="answer" icon={Clock3} colour="amber" title={t("answer")} hint={t("answerHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DraftField group="care" field="answer_minutes" />
          <DraftField group="care" field="finish_hours" />
        </div>
      </Panel>
      <Panel id="share" icon={Eye} colour="ocean" title={t("share")} hint={t("shareHint")} flush>
        <div className="px-4 pb-4 lg:px-5">
          <DraftField group="care" field="share" />
        </div>
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="care"
            field="see_all"
            tile={<IconTile icon={Eye} colour="plum" size="sm" />}
          />
        </div>
        <div className="border-t border-glass-line">
          <DraftSwitch
            group="care"
            field="ask_stars"
            tile={<IconTile icon={Star} colour="amber" size="sm" />}
          />
        </div>
      </Panel>
      <Panel
        icon={Phone}
        colour="teal"
        title={t("contact")}
        hint={t("contactHint")}
        action={
          <Button asChild variant="secondary" size="sm">
            <Link href="/admin/control#support">{t("contactOpen")}</Link>
          </Button>
        }
      />
    </>
  );
}
