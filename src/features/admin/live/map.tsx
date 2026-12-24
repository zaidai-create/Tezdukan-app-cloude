"use client";

import { cn } from "cn";
import { House, MapPinOff, Store, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapPoint } from "@/components/maps/base";
import { type MapLine, type MapMarker, PointsMap } from "@/components/maps/points-map";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { NothingHere } from "../ui/list";
import { byDue, type ClockState, readClock, worstOf } from "./clock";
import { LiveCard } from "./card";
import type { LiveOrder } from "./schemas";

const fills: Record<ClockState, string> = {
  asleep: "bg-surface text-muted",
  calm: "bg-primary text-on-action",
  soon: "bg-awning text-on-awning",
  late: "bg-danger text-on-danger",
};
const strokes: Record<ClockState, string> = {
  asleep: "stroke-muted",
  calm: "stroke-primary",
  soon: "stroke-awning-deep",
  late: "stroke-danger",
};
const ranks: Record<ClockState, number> = { asleep: 0, calm: 1, soon: 2, late: 3 };

const placeOf = (place: { lat: number | null; lng: number | null }): MapPoint | null =>
  place.lat === null || place.lng === null ? null : { lat: place.lat, lng: place.lng };

function DukanFace({
  state,
  count,
  chosen,
}: {
  state: ClockState;
  count: number;
  chosen: boolean;
}) {
  return (
    <span
      className={cn(
        "relative flex size-10 items-center justify-center rounded-full border-2 border-surface shadow-raised transition-transform duration-150",
        fills[state],
        chosen && "scale-115 ring-3 ring-ink/70",
      )}
    >
      <Store aria-hidden className="size-5" strokeWidth={2} />
      {count > 1 ? (
        <span className="num absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-xs font-bold text-canvas">
          {formatNumber(count)}
        </span>
      ) : null}
    </span>
  );
}

function HomeFace({ state, chosen }: { state: ClockState; chosen: boolean }) {
  return (
    <span
      className={cn(
        "flex size-7 items-center justify-center rounded-full border-2 border-surface shadow-card transition-transform duration-150",
        fills[state],
        chosen && "scale-125 ring-3 ring-ink/70",
      )}
    >
      <House aria-hidden className="size-4" strokeWidth={2} />
    </span>
  );
}

/**
 * Where everything is: dukans with an order on its way, and the doors it goes to, in the colour of
 * their clock. A dukan on the map shows its orders in the list; a door shows its own.
 */
export function LiveMap({
  orders,
  now,
  mayMove,
  mayRemind,
  centre,
}: {
  orders: LiveOrder[];
  now: number;
  mayMove: boolean;
  mayRemind: boolean;
  centre: MapPoint;
}) {
  const t = useTranslations("admin.live");
  const users = useTranslations("admin.users");
  /** "shop:<id>" or "to:<order id>", the names of the markers. */
  const [chosen, setChosen] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const states = useMemo(
    () => new Map(orders.map((order) => [order.id, readClock(order, now).state] as const)),
    [orders, now],
  );
  const { markers, lines } = useMemo(() => {
    const markers: MapMarker[] = [];
    const lines: MapLine[] = [];
    const byShop = new Map<string, LiveOrder[]>();
    for (const order of orders) {
      byShop.set(order.shop.id, [...(byShop.get(order.shop.id) ?? []), order]);
    }
    for (const [id, own] of byShop) {
      const shop = own[0]?.shop;
      const place = shop ? placeOf(shop) : null;
      if (!shop || !place) continue;
      const state = worstOf(own.map((order) => states.get(order.id) ?? "calm"));
      markers.push({
        id: `shop:${id}`,
        ...place,
        label: t("map.dukan", { name: shop.name, count: own.length }),
        rank: 10 + ranks[state],
        face: <DukanFace state={state} count={own.length} chosen={chosen === `shop:${id}`} />,
      });
    }
    for (const order of orders) {
      const door = placeOf(order.to);
      if (!door) continue;
      const state = states.get(order.id) ?? "calm";
      const own = chosen === `to:${order.id}` || chosen === `shop:${order.shop.id}`;
      markers.push({
        id: `to:${order.id}`,
        ...door,
        label: t("map.home", { number: order.number, name: order.buyer.name || users("noName") }),
        rank: ranks[state],
        face: <HomeFace state={state} chosen={chosen === `to:${order.id}`} />,
      });
      const from = placeOf(order.shop);
      // Only what travels now, or what was asked for: all lines at once are a tangle.
      if (from && (own || order.status === "out_for_delivery")) {
        lines.push({ id: order.id, from, to: door, className: strokes[state] });
      }
    }
    return { markers, lines };
  }, [orders, states, chosen, t, users]);

  const shopId = chosen?.startsWith("shop:") ? chosen.slice(5) : null;
  const orderId = chosen?.startsWith("to:") ? chosen.slice(3) : null;
  const shown = orders.filter((order) => !shopId || order.shop.id === shopId).sort(byDue);
  const shopName = shown[0]?.shop.name;

  useEffect(() => {
    if (!orderId) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.current
      ?.querySelector(`[data-order="${orderId}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [orderId]);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <PointsMap
        markers={markers}
        lines={lines}
        centre={centre}
        chosen={chosen}
        onChoose={(id) => setChosen((was) => (was === id ? null : id))}
        label={t("map.label")}
        className="h-[52svh] rounded-xl shadow-card ring-1 ring-glass-line lg:sticky lg:top-24 lg:h-[calc(100svh-8.5rem)]"
      />
      <div className="flex min-w-0 flex-col gap-2">
        {shopId && shopName ? (
          <p className="glass-chip flex min-h-11 items-center gap-2 rounded-full ps-4 text-base font-semibold text-ink">
            <span dir="auto" className="min-w-0 flex-1 truncate match-parent">
              {shopName}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("map.fit")}
              onClick={() => setChosen(null)}
            >
              <X aria-hidden strokeWidth={1.75} />
            </Button>
          </p>
        ) : null}
        {shown.length === 0 ? (
          <div className="glass-panel rounded-xl">
            <NothingHere icon={MapPinOff} title={t("empty")} hint={t("emptyHint")} />
          </div>
        ) : (
          <ul ref={list} className="flex flex-col gap-2">
            {shown.map((order) => (
              <LiveCard
                key={order.id}
                order={order}
                now={now}
                mayMove={mayMove}
                mayRemind={mayRemind}
                chosen={order.id === orderId}
                onShow={placeOf(order.to) ? () => setChosen(`to:${order.id}`) : undefined}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
