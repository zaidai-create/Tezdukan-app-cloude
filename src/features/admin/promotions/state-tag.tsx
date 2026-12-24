import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/format";
import type { PromotionState } from "./data";
import type { T } from "./fields";

const tones: Record<PromotionState, StatusTone> = {
  on: "success",
  off: "neutral",
  later: "warning",
  ended: "neutral",
  used_up: "neutral",
};

export function StateTag({ t, state }: { t: T; state: PromotionState }) {
  return <StatusBadge tone={tones[state]}>{t(`promotions.state.${state}`)}</StatusBadge>;
}

/** "Starts 25/12/2026, 9:00 am" or "Ends …"; nothing for one that simply runs. */
export function Period({
  t,
  row,
}: {
  t: T;
  row: { state: PromotionState; starts_at: string; ends_at: string | null };
}) {
  const [key, time] =
    row.state === "later"
      ? (["starts", row.starts_at] as const)
      : row.state === "ended"
        ? (["ended", row.ends_at] as const)
        : (["ends", row.ends_at] as const);
  if (!time) return null;
  return (
    <>
      {t(`promotions.${key}`)} <bdi dir="ltr">{formatDateTime(time)}</bdi>
    </>
  );
}
