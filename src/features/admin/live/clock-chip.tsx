"use client";

import { cn } from "cn";
import { Clock3, Moon } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatTime } from "@/lib/format";
import { type ClockState, type Reading, waitOf } from "./clock";
import type { OrderClock } from "./schemas";

const looks: Record<ClockState, string> = {
  asleep: "bg-glass-well text-muted",
  calm: "bg-primary-soft text-primary-strong",
  soon: "bg-awning-soft text-awning-ink",
  late: "bg-danger-soft text-danger-ink",
};

const bars: Record<ClockState, string> = {
  asleep: "bg-transparent",
  calm: "bg-primary",
  soon: "bg-awning",
  late: "bg-danger",
};

/** "7 min left", "12 min late": the words of an order's clock. */
export function useWait() {
  const t = useTranslations("admin.live");
  return (reading: Reading): string => {
    const { unit, value } = waitOf(reading.minutes);
    const time = t(`time.${unit}`, { value: String(value) });
    return reading.state === "late" ? t("over", { time }) : t("left", { time });
  };
}

export function ClockChip({
  reading,
  since,
  className,
}: {
  reading: Reading;
  since: OrderClock["since"];
  className?: string;
}) {
  const wait = useWait();
  const asleep = reading.state === "asleep";
  const Icon = asleep ? Moon : Clock3;
  return (
    <span
      className={cn(
        "num inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-sm font-semibold whitespace-nowrap",
        looks[reading.state],
        className,
      )}
    >
      <Icon aria-hidden className="size-4" strokeWidth={1.75} />
      {asleep ? <bdi dir="ltr">{formatTime(since)}</bdi> : wait(reading)}
    </span>
  );
}

/** How much of the time is used, as a thin line along the top of a card. */
export function ClockLine({ reading }: { reading: Reading }) {
  return (
    <span
      aria-hidden
      className="absolute inset-x-3.5 top-0 h-1 overflow-hidden rounded-b-full bg-glass-well"
    >
      <span
        className={cn("block h-full rounded-full", bars[reading.state])}
        style={{ width: `${Math.round(reading.used * 100)}%` }}
      />
    </span>
  );
}
