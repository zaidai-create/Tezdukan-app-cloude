import { cn } from "cn";
import type { getTranslations } from "next-intl/server";
import { formatRs } from "@/lib/money";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** The colours the dukandar sees too: amber is still to be paid, green is theirs to get. */
export const balanceTone = (paisa: number): string =>
  paisa > 0 ? "text-awning-ink" : paisa < 0 ? "text-primary-strong" : "text-muted";

export const balanceWord = (t: T, paisa: number): string =>
  paisa > 0 ? t("money.owesUs") : paisa < 0 ? t("money.weOwe") : t("money.clear");

/** Who owes whom, in one figure and three words. */
export function Balance({ t, paisa, className }: { t: T; paisa: number; className?: string }) {
  return (
    <span className={cn("flex flex-col items-end text-end", className)}>
      <span className={cn("num text-base font-semibold", balanceTone(paisa))}>
        {formatRs(Math.abs(paisa))}
      </span>
      <span className="text-sm text-muted">{balanceWord(t, paisa)}</span>
    </span>
  );
}
