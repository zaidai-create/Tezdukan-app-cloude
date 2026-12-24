import type { getTranslations } from "next-intl/server";
import { percentChange } from "@/features/shop-report/figures";
import type { Delta } from "../ui/stat";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** "12% up" against the period before; nothing when there is nothing to compare with. */
export function deltaOf(t: T, now: number, before: number, good?: "up" | "down"): Delta | null {
  const change = percentChange(now, before);
  if (change === null) return null;
  const percent = Math.abs(change);
  if (change === 0) return { text: t("change.same"), way: "same", good };
  return change > 0
    ? { text: t("change.up", { percent }), way: "up", good }
    : { text: t("change.down", { percent }), way: "down", good };
}
