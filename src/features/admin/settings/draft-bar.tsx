"use client";

import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatRs } from "@/lib/money";
import { toValue } from "../core/fields";
import { LaterButton } from "../ui/later-button";
import { useDraft } from "./draft";

/**
 * Floats over the page while something is not live yet: how much changed, and what to do with
 * it. Changes that stop people from ordering ask once more first, in plain words.
 */
export function DraftBar() {
  const t = useTranslations("admin.settings");
  const common = useTranslations("common");
  const draft = useDraft();
  const still = useReducedMotion();
  const [asking, setAsking] = useState(false);
  const count = draft.changed.length;
  const risks = useRisks();

  // Toasts rise above the bar instead of covering it.
  useEffect(() => {
    if (count === 0) return;
    const root = document.documentElement;
    root.style.setProperty("--toast-lift", "104px");
    return () => {
      root.style.removeProperty("--toast-lift");
    };
  }, [count]);

  const go = async () => {
    if (!draft.build()) return setAsking(false);
    await draft.save();
    setAsking(false);
  };

  return (
    <>
      <div className="pointer-events-none sticky bottom-4 z-30 flex justify-center px-2 lg:bottom-6">
        <AnimatePresence>
          {count > 0 ? (
            <motion.div
              initial={still ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={still ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="glass pointer-events-auto flex w-full max-w-2xl flex-wrap items-center gap-1.5 rounded-2xl p-2"
            >
              <p
                role="status"
                className="flex min-w-0 flex-1 items-center gap-2 ps-2 text-base font-semibold text-ink"
              >
                <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-awning" />
                {t("unsaved", { count })}
              </p>
              <Button variant="ghost" disabled={draft.pending} onClick={draft.discard}>
                {t("discard")}
              </Button>
              {/* A line of its own on a phone, where all three do not fit beside the text. */}
              <div className="flex w-full items-center gap-1.5 sm:w-auto">
                <LaterButton disabled={draft.pending} onPick={(at) => void draft.plan(at)} />
                <Button
                  className="flex-1 sm:flex-none"
                  loading={draft.pending && !asking}
                  onClick={() => (risks.length > 0 ? setAsking(true) : void go())}
                >
                  {t("goLive")}
                </Button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("riskTitle")}</DialogTitle>
            <DialogDescription>{t("riskBody")}</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-2">
            {risks.map((risk) => (
              <li
                key={risk}
                className="flex items-start gap-2.5 rounded-md bg-awning-soft px-3 py-2.5 text-base font-semibold text-awning-ink"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
                {risk}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {common("cancel")}
            </Button>
            <Button loading={draft.pending} onClick={() => void go()}>
              {t("riskConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What the draft would do to people that they would not like, in plain words. */
function useRisks(): string[] {
  const t = useTranslations("admin.settings.risks");
  const { groups, changed, read, saved } = useDraft();
  const number = (group: string, field: string, from: typeof read): number => {
    const spec = groups[group]?.specs.find((item) => item.name === field);
    const value = spec ? toValue(spec, from(group, field)) : null;
    return value?.ok && typeof value.value === "number" ? value.value : 0;
  };
  return changed.flatMap(({ group, field }) => {
    const now = read(group, field);
    switch (`${group}.${field}`) {
      case "ordering.customer_orders":
        return now === false ? [t("customerOrders")] : [];
      case "ordering.stock_orders":
        return now === false ? [t("stockOrders")] : [];
      case "maintenance.on":
        return now === true ? [t("maintenance")] : [];
      case "android.min_code":
        return now === "" ? [] : [t("minVersion")];
      case "delivery.decided_by":
        return now === "platform" ? [t("platformFees")] : [];
      case "delivery.fee_paisa": {
        const before = number(group, field, saved);
        const after = number(group, field, read);
        const big = before === 0 ? after > 0 : Math.abs(after - before) / before > 0.2;
        return big ? [t("fee", { from: formatRs(before), to: formatRs(after) })] : [];
      }
      case "money.commission_bps": {
        const before = number(group, field, saved);
        const after = number(group, field, read);
        const say = (bps: number) => String(bps / 100);
        return after > before ? [t("commission", { from: say(before), to: say(after) })] : [];
      }
      default:
        return [];
    }
  });
}
