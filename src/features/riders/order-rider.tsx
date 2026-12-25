"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bike, House, Phone, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import type { MapPoint } from "@/components/maps/base";
import { type MapLine, type MapMarker, PointsMap } from "@/components/maps/points-map";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useRelativeTime } from "@/hooks/use-relative-time";
import { telHref } from "@/lib/contact";
import { haptic } from "@/lib/haptics";
import { askRider } from "./actions";
import { orderRiderKey, useOrderRider } from "./queries";
import type { OrderRider } from "./schemas";

const placeOf = (
  place: { lat: number | null; lng: number | null } | null | undefined,
): MapPoint | null =>
  !place || place.lat === null || place.lng === null ? null : { lat: place.lat, lng: place.lng };

/**
 * The rider of one order. The dukan asks for one here and sees who comes; the customer sees who
 * brings the order, and where they are once the goods are on the way.
 */
export function OrderRiderCard({
  orderId,
  initial,
  forShop = false,
}: {
  orderId: string;
  initial: OrderRider;
  forShop?: boolean;
}) {
  const t = useTranslations("riders");
  const info = useOrderRider(orderId, initial);
  const { rider, status } = info;
  if (forShop && info.can_ask && info.on) return <Ask orderId={orderId} />;
  if (!status || status === "cancelled" || (!rider && !forShop)) return null;
  const tel = telHref(rider?.phone);
  const word = forShop
    ? t(`forDukan.${status}`)
    : status === "picked" || status === "delivered" || status === "going"
      ? t(`forCustomer.${status}`)
      : null;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <div className="flex items-center gap-3">
        {rider ? (
          <Avatar className="size-12">
            <AvatarFallback name={rider.name} />
          </Avatar>
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
            <Bike aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span
            dir="auto"
            className="block match-parent font-heading text-lg font-semibold text-ink"
          >
            {rider?.name ?? t("finding")}
          </span>
          <span className="block text-base text-pretty text-muted">
            {word}
            {rider && status !== "delivered" ? (
              <span className="num block text-sm">
                {t(`vehicle.${rider.vehicle}`)}
                {rider.plate ? <bdi>{` · ${rider.plate}`}</bdi> : null}
              </span>
            ) : null}
          </span>
        </span>
        {tel && rider ? (
          <a
            href={tel}
            aria-label={t("call", { name: rider.name })}
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
          >
            <Phone aria-hidden className="size-5" strokeWidth={1.75} />
          </a>
        ) : null}
      </div>
      {info.spot ? <LivePlace info={info} forShop={forShop} /> : null}
      {forShop && info.can_unask ? <Unask orderId={orderId} /> : null}
    </section>
  );
}

function useAsk(orderId: string) {
  const t = useTranslations("riders");
  const client = useQueryClient();
  const [pending, start] = useTransition();
  const ask = (wanted: boolean) =>
    start(async () => {
      const answer = await askRider(orderId, wanted).catch(() => null);
      await client.invalidateQueries({ queryKey: orderRiderKey(orderId) });
      if (answer?.ok) {
        haptic("success");
        toast.success(wanted ? t("asked") : t("unasked"));
      } else {
        haptic("warning");
        toast.error(t(`errors.${answer?.error ?? "generic"}`));
      }
    });
  return { ask, pending };
}

/** The dukan has nobody to send: one press, and TezDukan sends a rider. */
function Ask({ orderId }: { orderId: string }) {
  const t = useTranslations("riders");
  const { ask, pending } = useAsk(orderId);
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
        <Bike aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block font-heading text-lg font-semibold text-ink">{t("askTitle")}</span>
        <span className="block text-base text-pretty text-muted">{t("askHint")}</span>
      </span>
      <Button
        variant="secondary"
        className="max-sm:w-full"
        loading={pending}
        onClick={() => ask(true)}
      >
        {t("ask")}
      </Button>
    </section>
  );
}

function Unask({ orderId }: { orderId: string }) {
  const t = useTranslations("riders");
  const { ask, pending } = useAsk(orderId);
  return (
    <Button variant="ghost" className="self-start" loading={pending} onClick={() => ask(false)}>
      {t("unask")}
    </Button>
  );
}

const Face = ({ icon: Icon, main = false }: { icon: typeof Bike; main?: boolean }) => (
  <span
    className={
      main
        ? "flex size-11 items-center justify-center rounded-full border-2 border-surface bg-primary text-on-action shadow-raised"
        : "flex size-9 items-center justify-center rounded-full border-2 border-surface bg-ink text-canvas shadow-card"
    }
  >
    <Icon aria-hidden className={main ? "size-6" : "size-5"} strokeWidth={2} />
  </span>
);

function LivePlace({ info, forShop }: { info: OrderRider; forShop: boolean }) {
  const t = useTranslations("riders");
  const ago = useRelativeTime(info.spot?.at ?? null);
  if (!info.spot) return null;
  const spot = { lat: info.spot.lat, lng: info.spot.lng };
  // Before the goods are fetched the way leads to the dukan, afterwards to the door.
  const toShop = forShop && info.status === "going";
  const end = placeOf(toShop ? info.shop : info.door);
  const markers: MapMarker[] = [
    {
      id: "rider",
      ...spot,
      label: info.rider?.name ?? "",
      rank: 10,
      face: <Face icon={Bike} main />,
    },
    ...(end
      ? [
          {
            id: "end",
            ...end,
            label: toShop ? t("yourDukan") : t("door"),
            face: <Face icon={toShop ? Store : House} />,
          },
        ]
      : []),
  ];
  const lines: MapLine[] = end
    ? [{ id: "way", from: spot, to: end, className: "stroke-primary" }]
    : [];
  return (
    <>
      <PointsMap
        markers={markers}
        lines={lines}
        centre={spot}
        label={t("mapLabel")}
        className="h-56 overflow-hidden rounded-md"
      />
      {info.spot.at ? <p className="num text-sm text-muted">{t("seen", { ago })}</p> : null}
    </>
  );
}
