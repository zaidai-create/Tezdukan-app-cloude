import { StatusBadge } from "@/components/ui/status-badge";
import type { T } from "../shops/fields";
import type { Rider } from "./schemas";

/** What the rider is doing now, in one mark. */
export function RiderState({ t, rider }: { t: T; rider: Rider }) {
  if (!rider.is_active) return <StatusBadge tone="danger">{t("riders.state.stopped")}</StatusBadge>;
  if (!rider.user_id) return <StatusBadge tone="warning">{t("riders.state.waiting")}</StatusBadge>;
  if (!rider.on_duty) return <StatusBadge tone="neutral">{t("riders.state.off")}</StatusBadge>;
  return (
    <StatusBadge tone="success">
      {rider.jobs > 0 ? t("riders.jobs", { count: rider.jobs }) : t("riders.state.on")}
    </StatusBadge>
  );
}
