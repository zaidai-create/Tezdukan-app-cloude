import type { useTranslations } from "next-intl";
import { riderReasonOf } from "@/features/riders/schemas";

type Reasons = ReturnType<typeof useTranslations<"notifications.events.riderReasons">>;

/** What the rider pressed ("Nobody answers"), or their own words from an older app. */
export function problemWord(reasons: Reasons, problem: string): string {
  const reason = riderReasonOf(problem);
  return reason ? reasons(reason) : problem;
}
