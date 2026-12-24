"use client";

import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { DraftField, useDraft } from "../settings/draft";
import { Panel } from "../ui/panel";

/** Where one group of customers ends and the next begins. The groups follow at once. */
export function GroupRules() {
  const t = useTranslations("admin.crm.groups");
  const draft = useDraft();
  return (
    <Panel
      id="group-rules"
      icon={SlidersHorizontal}
      colour="ocean"
      title={t("rulesTitle")}
      hint={t("rulesHint")}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(draft.groups.customers?.specs ?? []).map((spec) => (
          <DraftField key={spec.name} group="customers" field={spec.name} />
        ))}
      </div>
    </Panel>
  );
}
