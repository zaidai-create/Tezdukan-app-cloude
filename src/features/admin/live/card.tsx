"use client";

import { cn } from "cn";
import {
  ArrowRight,
  BellRing,
  Bike,
  Ellipsis,
  MapPin,
  MessageSquareShare,
  NotebookPen,
  Phone,
  Sparkles,
  Store,
  UserRound,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { localName } from "@/features/ordering/labels";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatTime } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { nextStep } from "../orders/steps";
import { ActionButton } from "../ui/action-button";
import { Ago } from "../ui/ago";
import { readClock } from "./clock";
import { ClockChip, ClockLine } from "./clock-chip";
import { useRemind } from "./remind-button";
import type { LiveOrder } from "./schemas";

const small =
  "flex size-11 shrink-0 items-center justify-center rounded-full text-primary-strong outline-none transition-colors hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [&_svg]:size-5";

/** One order on its way: whose it is, how long is left, and what can be done from here. */
export function LiveCard({
  order,
  now,
  mayMove,
  mayRemind,
  chosen = false,
  onShow,
}: {
  order: LiveOrder;
  now: number;
  /** The orders desk moves orders; the others look on and help. */
  mayMove: boolean;
  mayRemind: boolean;
  chosen?: boolean;
  /** Shows the order on the map beside the list. */
  onShow?: () => void;
}) {
  const t = useTranslations("admin");
  const status = useTranslations("customerOrders.status");
  const locale = useLocale();
  const { remind, pending } = useRemind();
  const { shop, buyer } = order;
  const reading = readClock(order, now);
  const area = shop.area ? localName({ name: shop.area, name_ur: shop.area_ur }, locale) : null;
  const tel = telHref(shop.phone);
  const chat = whatsappHref(shop.whatsapp ?? shop.phone);
  const callBuyer = telHref(buyer.phone);
  const { rider } = order;
  const callRider = telHref(rider?.phone);
  const next = mayMove ? nextStep("customer", order.status) : null;
  const to = (["accepted", "packed", "out_for_delivery", "delivered"] as const).find(
    (item) => item === next,
  );

  return (
    <li
      data-order={order.id}
      className={cn(
        "glass-panel relative flex flex-col gap-2 rounded-lg p-3.5 pb-2 transition-shadow duration-150 has-[a[data-card]:hover]:shadow-raised",
        chosen && "ring-2 ring-primary",
      )}
    >
      <ClockLine reading={reading} />
      <div className="flex items-start gap-2 pt-1">
        <Link
          href={`/admin/orders/customer/${order.id}`}
          data-card=""
          className="min-w-0 flex-1 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <span dir="auto" className="line-clamp-2 match-parent text-base font-semibold text-ink">
            {shop.name}
          </span>
        </Link>
        <ClockChip reading={reading} since={order.since} />
      </div>
      <p className="-mt-2 flex min-w-0 text-sm text-muted">
        <span dir="ltr" className="num shrink-0">
          {order.number}
        </span>
        {area ? <span className="shrink-0 px-1">·</span> : null}
        {area ? (
          <span dir="auto" className="min-w-0 truncate">
            {area}
          </span>
        ) : null}
      </p>
      <p className="num flex min-w-0 items-baseline gap-2 text-sm">
        <span dir="auto" className="min-w-0 flex-1 truncate match-parent text-ink">
          {buyer.name || t("users.noName")}
        </span>
        <span className="shrink-0 text-muted">
          {t("orders.itemsTitle", { count: order.items })}
        </span>
        <span className="shrink-0 font-semibold text-ink">{formatRs(order.total_paisa)}</span>
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span>
          {reading.state === "asleep" ? (
            t("live.opens", { time: `\u2066${formatTime(order.since)}\u2069` })
          ) : (
            <Ago value={order.created_at} />
          )}
        </span>
        {order.is_first ? (
          <span className="inline-flex items-center gap-1 text-primary-strong">
            <Sparkles aria-hidden className="size-4" strokeWidth={1.75} />
            {t("live.first")}
          </span>
        ) : null}
        {order.has_note ? (
          <span className="inline-flex items-center gap-1">
            <NotebookPen aria-hidden className="size-4" strokeWidth={1.75} />
            {t("live.hasNote")}
          </span>
        ) : null}
        {order.reminders > 0 ? (
          <span className="inline-flex items-center gap-1">
            <BellRing aria-hidden className="size-4" strokeWidth={1.75} />
            {t("live.reminded", { count: order.reminders })}
          </span>
        ) : null}
        {rider ? (
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1",
              rider.problem
                ? "text-danger-ink"
                : rider.status === "wanted"
                  ? "text-awning-ink"
                  : "text-primary-strong",
            )}
          >
            <Bike aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span dir="auto" className="truncate">
              {rider.status === "wanted" || !rider.name
                ? t("live.riderWanted")
                : t("live.rider", { name: `\u2068${rider.name}\u2069` })}
            </span>
          </span>
        ) : null}
      </div>
      <div className="relative z-10 -mx-2 flex items-center border-t border-glass-line pt-1">
        {tel ? (
          <a href={tel} aria-label={`${t("live.callDukan")}: ${shop.name}`} className={small}>
            <Phone aria-hidden strokeWidth={1.75} />
          </a>
        ) : null}
        {mayRemind ? (
          <button
            type="button"
            aria-label={`${t("live.remind")}: ${order.number}`}
            disabled={pending}
            onClick={() => void remind(order.id)}
            className={small}
          >
            <BellRing aria-hidden strokeWidth={1.75} />
          </button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t("live.more", { number: order.number })}
              className={small}
            >
              <Ellipsis aria-hidden strokeWidth={1.75} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-60">
            {chat ? (
              <DropdownMenuItem asChild>
                <a href={chat} target="_blank" rel="noopener noreferrer">
                  <MessageSquareShare aria-hidden strokeWidth={1.75} />
                  {t("live.chatDukan")}
                </a>
              </DropdownMenuItem>
            ) : null}
            {callBuyer ? (
              <DropdownMenuItem asChild>
                <a href={callBuyer}>
                  <UserRound aria-hidden strokeWidth={1.75} />
                  {t("live.callBuyer")}
                </a>
              </DropdownMenuItem>
            ) : null}
            {callRider ? (
              <DropdownMenuItem asChild>
                <a href={callRider}>
                  <Bike aria-hidden strokeWidth={1.75} />
                  {t("live.callRider")}
                </a>
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild>
              <Link href={`/admin/shops/${shop.id}`}>
                <Store aria-hidden strokeWidth={1.75} />
                {t("live.openDukan")}
              </Link>
            </DropdownMenuItem>
            {onShow ? (
              <DropdownMenuItem onSelect={onShow}>
                <MapPin aria-hidden strokeWidth={1.75} />
                {t("live.map.show")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {to ? (
          <ActionButton
            variant="ghost"
            className="ms-auto min-w-0 text-primary-strong"
            change={{
              kind: "order",
              target: { kind: "customer", id: order.id },
              patch: { status: to },
            }}
            ask={{
              title: t("orders.moveTitle", { status: status(to) }),
              body: `${shop.name}, ${order.number}. ${t("orders.moveBody")}`,
              confirm: t("orders.moveConfirm"),
            }}
            done={t("orders.moved")}
          >
            <span className="truncate">{t(`live.next.${to}`)}</span>
            <ArrowRight aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
          </ActionButton>
        ) : null}
      </div>
    </li>
  );
}
