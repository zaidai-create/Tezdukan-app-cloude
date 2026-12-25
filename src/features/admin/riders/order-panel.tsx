import { Bike, TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import type { OrderRider } from "@/features/riders/schemas";
import { Link } from "@/i18n/navigation";
import { ContactLinks } from "../ui/contact";
import { Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { GiveSheet } from "./give-sheet";
import { problemWord } from "./problem";
import { jobTone } from "./status";

/** Who of TezDukan's own riders brings one order, with the way to choose or change them. */
export async function OrderRiderPanel({
  order,
  info,
  mayGive,
}: {
  order: { id: string; number: string; shop: string; status: string };
  info: OrderRider;
  mayGive: boolean;
}) {
  const { rider, status } = info;
  const open = order.status === "accepted" || order.status === "packed";
  // With riders off, an order that never had one says nothing about them.
  if (!status && !(info.on && open)) return null;
  const [t, reasons] = await Promise.all([
    getTranslations("admin.riders"),
    getTranslations("notifications.events.riderReasons"),
  ]);
  const waits = status === "wanted" || status === "given" || status === "going";
  return (
    <Panel
      icon={Bike}
      colour="teal"
      title={t("onOrder")}
      action={
        mayGive && open ? (
          <GiveSheet order={order} current={rider?.id ?? null} hasJob={waits}>
            {rider ? t("change") : t("give.short")}
          </GiveSheet>
        ) : null
      }
    >
      {status ? (
        <StatusBadge tone={jobTone[status]}>{t(`job.${status}`)}</StatusBadge>
      ) : (
        <p className="text-base text-muted">{t("onOrderNone")}</p>
      )}
      {rider ? (
        <div className="mt-3 flex flex-col gap-3">
          <div className="min-w-0">
            {rider.id ? (
              <Link
                href={`/admin/riders/${rider.id}`}
                className="block truncate match-parent text-base font-semibold text-ink outline-none hover:underline focus-visible:underline"
                dir="auto"
              >
                {rider.name}
              </Link>
            ) : (
              <p dir="auto" className="truncate match-parent text-base font-semibold text-ink">
                {rider.name}
              </p>
            )}
            {rider.phone ? <PhoneText phone={rider.phone} /> : null}
          </div>
          <ContactLinks phone={rider.phone} />
        </div>
      ) : null}
      {info.problem ? (
        <p className="mt-2 flex items-start gap-2 text-base text-danger-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
          {problemWord(reasons, info.problem)}
        </p>
      ) : null}
    </Panel>
  );
}
