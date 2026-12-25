"use client";

import { cn } from "cn";
import { Bike, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatRs } from "@/lib/money";
import { toValue } from "../core/fields";
import { DraftField, useDraft } from "../settings/draft";
import { feeFor, type Terms } from "./fees";

/** Who sets the fees, the fees themselves, and what a customer would really pay. */
export function DeliveryDefaults() {
  const t = useTranslations("admin.deliveryPage");
  const draft = useDraft();
  const group = draft.groups.delivery;
  const by = draft.read("delivery", "decided_by");

  return (
    <>
      <div
        role="radiogroup"
        aria-label={t("whoDecides")}
        data-draft="delivery.decided_by"
        className="grid grid-cols-1 gap-3 border-t border-glass-line p-4 sm:grid-cols-2 lg:px-5"
      >
        {(["dukan", "platform"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={by === value}
            disabled={!group?.canEdit || draft.pending}
            onClick={() => draft.set("delivery", "decided_by", value)}
            className={cn(
              "flex items-start gap-3 rounded-lg border p-4 text-start transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
              by === value
                ? "border-primary bg-primary-soft"
                : "border-glass-line bg-glass-well hover:bg-glass-hover",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border",
                by === value
                  ? "border-primary bg-primary text-on-action"
                  : "border-border-strong bg-surface",
              )}
            >
              {by === value ? <Check className="size-4" strokeWidth={2.5} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-base font-semibold text-ink">{t(`${value}.title`)}</span>
              <span className="block text-sm text-pretty text-muted">{t(`${value}.hint`)}</span>
            </span>
          </button>
        ))}
      </div>
      {by === "platform" ? (
        <>
          <div className="grid grid-cols-1 gap-4 border-t border-glass-line p-4 sm:grid-cols-2 lg:p-5">
            <DraftField group="delivery" field="fee_paisa" />
            <DraftField group="delivery" field="free_above_paisa" />
            <DraftField group="delivery" field="min_order_paisa" />
            <DraftField group="delivery" field="eta_minutes" />
          </div>
          <Example />
        </>
      ) : null}
    </>
  );
}

/** The numbers above as a customer meets them. */
function Example() {
  const t = useTranslations("admin.deliveryPage.example");
  const draft = useDraft();
  const number = (field: string): number | null => {
    const spec = draft.groups.delivery?.specs.find((item) => item.name === field);
    const value = spec ? toValue(spec, draft.read("delivery", field)) : null;
    return value?.ok && typeof value.value === "number" ? value.value : null;
  };
  const terms: Terms = {
    fee: number("fee_paisa"),
    freeAbove: number("free_above_paisa"),
    minOrder: number("min_order_paisa"),
    eta: number("eta_minutes"),
  };
  if (terms.fee === null || terms.minOrder === null || terms.eta === null) return null;
  // A bill people really have: small enough to pay the fee, never below the smallest order.
  const bill = Math.max(50_000, terms.minOrder);
  const fee = feeFor(bill, terms);
  return (
    <div className="flex items-start gap-3 border-t border-glass-line px-4 py-4 lg:px-5">
      <Bike aria-hidden className="mt-0.5 size-6 shrink-0 text-primary-strong" strokeWidth={1.75} />
      <p className="num text-base text-pretty text-ink">
        {t("pays", {
          bill: formatRs(bill),
          fee: fee === 0 ? t("free") : formatRs(fee),
          total: formatRs(bill + fee),
        })}{" "}
        {terms.freeAbove ? t("freeAbove", { amount: formatRs(terms.freeAbove) }) : t("neverFree")}{" "}
        {t("rest", { min: formatRs(terms.minOrder), minutes: String(terms.eta) })}
      </p>
    </div>
  );
}
