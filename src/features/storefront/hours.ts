import type { useTranslations } from "next-intl";
import { z } from "zod";
import { clockLabel } from "@/lib/platform/schema";

export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];

/** Whether a dukan is open right now, worked out by the database. Null when it set no hours. */
export const shopHoursSchema = z
  .object({
    open: z.boolean(),
    /** When it closes; null when it is open round the clock. */
    until: z.string().nullable().optional(),
    opens: z.string().optional(),
    day: z.enum(weekdays).optional(),
    in_days: z.number().int().optional(),
    /** Whether orders placed while it is closed are taken anyway. */
    accepts: z.boolean().default(true),
  })
  .nullable()
  .catch(null)
  .default(null);
export type ShopHours = z.infer<typeof shopHoursSchema>;

type HasHours = { is_live: boolean; hours: ShopHours };

export const isOpenNow = (shop: HasHours) => shop.is_live && (shop.hours?.open ?? true);

/** A closed dukan may still take orders and send them when it opens. */
export const takesOrdersNow = (shop: HasHours) =>
  shop.is_live && (isOpenNow(shop) || (shop.hours?.accepts ?? true));

/** "Open until 11 pm", "Closed, opens 8 am"; null when there is nothing worth saying. */
export function hoursLine(
  t: ReturnType<typeof useTranslations<"storefront.hours">>,
  hours: ShopHours,
): string | null {
  if (!hours) return null;
  if (hours.open) return hours.until ? t("until", { time: clockLabel(hours.until) }) : null;
  if (!hours.opens) return t("closed");
  const time = clockLabel(hours.opens);
  if (hours.in_days === 0) return t("opensToday", { time });
  if (hours.in_days === 1) return t("opensTomorrow", { time });
  return hours.day ? t("opensOn", { time, day: t(`days.${hours.day}`) }) : t("closed");
}
