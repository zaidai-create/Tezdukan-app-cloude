"use client";

import { Truck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { MapPoint } from "@/components/maps/base";
import { Link } from "@/i18n/navigation";
import { LiveBoard } from "./board";
import { ClosedDukans } from "./closed";
import { LiveMap } from "./map";
import type { Live } from "./schemas";
import { LiveSound } from "./sound";
import { LiveTiles } from "./tiles";
import { useServerClock } from "./use-clock";

/** The board or the map, with one clock for everything on the screen. */
export function LiveView({
  live,
  as,
  tabs,
  centre,
  mayMove,
  mayRemind,
  mayOpen,
}: {
  live: Live & { now: number };
  as: "board" | "map";
  /** Board, map, limits: in one row with the sound, so the orders start higher up. */
  tabs: ReactNode;
  centre: MapPoint;
  mayMove: boolean;
  mayRemind: boolean;
  /** May switch a dukan on again. */
  mayOpen: boolean;
}) {
  const t = useTranslations("admin.live");
  const now = useServerClock(live.now);
  const shared = { orders: live.rows, now, mayMove, mayRemind };
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        {tabs}
        <LiveSound orders={live.rows} now={now} className="lg:order-last" />
        <span aria-hidden className="hidden flex-1 lg:block" />
        {live.stock_waiting > 0 ? (
          <Link
            href="/admin/orders?kind=b2b&view=waiting"
            className="num inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Truck aria-hidden className="size-5" strokeWidth={1.75} />
            {t("stock", { count: live.stock_waiting })}
          </Link>
        ) : null}
      </div>
      <ClosedDukans closed={live.closed} mayOpen={mayOpen} />
      <LiveTiles live={live} now={now} />
      {as === "map" ? <LiveMap {...shared} centre={centre} /> : <LiveBoard {...shared} />}
    </div>
  );
}
