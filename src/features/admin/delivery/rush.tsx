"use client";

import { CloudRain } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatRs } from "@/lib/money";
import { toValue } from "../core/fields";
import { DraftField, DraftSwitch, useDraft } from "../settings/draft";
import { IconTile } from "../ui/panel";
import type { Terms } from "./fees";

/**
 * Rush hour: a little more for delivery and a little more time, for a while. The dukan's own
 * numbers are kept underneath and come back when it ends (private.tg_delivery_terms).
 */
export function RushHour({ defaults }: { defaults: Terms }) {
  const t = useTranslations("admin.deliveryPage.rush");
  const draft = useDraft();
  const on = draft.read("rush", "on") === true;
  const number = (field: string): number | null => {
    const spec = draft.groups.rush?.specs.find((item) => item.name === field);
    const value = spec ? toValue(spec, draft.read("rush", field)) : null;
    return value?.ok && typeof value.value === "number" ? value.value : null;
  };
  const [fee, minutes] = [number("extra_fee_paisa"), number("extra_minutes")];

  return (
    <div className="border-t border-glass-line">
      <DraftSwitch
        group="rush"
        field="on"
        hintOn={t("on")}
        hintOff={t("off")}
        tile={<IconTile icon={CloudRain} colour={on ? "amber" : "ocean"} />}
      />
      {on ? (
        <>
          <div className="grid grid-cols-1 gap-4 border-t border-glass-line p-4 sm:grid-cols-2 lg:p-5">
            <DraftField group="rush" field="extra_fee_paisa" />
            <DraftField group="rush" field="extra_minutes" />
            <DraftField group="rush" field="ends_at" />
            <DraftField group="rush" field="area_ids" />
          </div>
          {fee !== null && minutes !== null && defaults.fee && defaults.eta ? (
            <p className="num border-t border-glass-line px-4 py-4 text-base text-pretty text-ink lg:px-5">
              {t("example", {
                fee: formatRs(defaults.fee),
                total: formatRs(defaults.fee + fee),
                minutes: String(defaults.eta),
                later: String(defaults.eta + minutes),
              })}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
