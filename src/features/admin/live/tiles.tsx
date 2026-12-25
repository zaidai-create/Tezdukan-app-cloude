"use client";

import { CircleCheck, Clock3, DoorOpen, MessageCircleReply } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { Stat } from "../ui/stat";
import { readClock } from "./clock";
import type { Live } from "./schemas";

/** Four numbers to read across the room: what is late, how fast today goes, what arrived. */
export function LiveTiles({ live, now }: { live: Live; now: number }) {
  const t = useTranslations("admin.live");
  const late = live.rows.filter((order) => readClock(order, now).state === "late").length;
  const { today } = live;
  const minutes = (value: number | null) =>
    value === null ? "–" : t("minutes", { minutes: formatNumber(value) });
  return (
    // On a phone the orders come first and the figures after them.
    <div className="grid grid-cols-2 gap-3 max-lg:order-last lg:grid-cols-4 lg:gap-4">
      <Stat
        icon={Clock3}
        colour={late > 0 ? "brick" : "green"}
        label={t("late")}
        value={formatNumber(late)}
        className={late > 0 ? "[&_bdi]:text-danger-ink" : undefined}
      >
        <span className="text-sm text-muted">
          {late === 0 ? t("lateNone") : t("lateOf", { count: live.rows.length })}
        </span>
      </Stat>
      <Stat
        icon={MessageCircleReply}
        colour="ocean"
        label={t("answer")}
        value={minutes(today.answer_minutes)}
      >
        <span className="text-sm text-muted">
          {today.answer_minutes === null ? t("nothingYet") : t("typical")}
        </span>
      </Stat>
      <Stat icon={DoorOpen} colour="teal" label={t("door")} value={minutes(today.door_minutes)}>
        <span className="text-sm text-muted">
          {today.door_minutes === null ? t("nothingYet") : t("typical")}
        </span>
      </Stat>
      <Stat
        icon={CircleCheck}
        colour="green"
        label={t("delivered")}
        value={formatNumber(today.delivered)}
      >
        <span className="num text-sm text-pretty text-muted">
          {[
            t("deliveredOf", { count: today.orders }),
            today.sales_paisa > 0 ? formatRs(today.sales_paisa) : null,
            today.missed > 0 ? t("missedToday", { count: today.missed }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </Stat>
    </div>
  );
}
