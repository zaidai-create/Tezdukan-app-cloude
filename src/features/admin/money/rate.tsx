"use client";

import { Scale } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatRs } from "@/lib/money";
import { toValue } from "../core/fields";
import { DraftField, useDraft } from "../settings/draft";

/** A bill people can picture. */
const EXAMPLE = 100_000;

/** The share TezDukan keeps, and what that means for one order. */
export function CommissionRate({ ownRates }: { ownRates: number }) {
  const t = useTranslations("admin.money.rate");
  const draft = useDraft();
  const spec = draft.groups.money?.specs.find((item) => item.name === "commission_bps");
  const typed = spec ? toValue(spec, draft.read("money", "commission_bps")) : null;
  const bps = typed?.ok && typeof typed.value === "number" ? typed.value : null;
  const share = bps === null ? null : Math.floor((EXAMPLE * bps) / 10_000);
  return (
    <div className="flex flex-col gap-4 border-t border-glass-line p-4 lg:flex-row lg:items-center lg:gap-8 lg:p-5">
      <div className="lg:w-56">
        <DraftField group="money" field="commission_bps" />
      </div>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Scale
          aria-hidden
          className="mt-0.5 size-6 shrink-0 text-primary-strong"
          strokeWidth={1.75}
        />
        <div className="min-w-0">
          <p className="num text-base text-pretty text-ink">
            {share === null || share === 0
              ? t("none")
              : t("example", {
                  bill: formatRs(EXAMPLE),
                  share: formatRs(share),
                  rest: formatRs(EXAMPLE - share),
                })}
          </p>
          <p className="text-sm text-pretty text-muted">
            {t("rules")}
            {ownRates > 0 ? ` ${t("own", { count: ownRates })}` : null}
          </p>
        </div>
      </div>
    </div>
  );
}
