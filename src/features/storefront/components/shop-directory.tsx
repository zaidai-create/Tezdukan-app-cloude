"use client";

import { cn } from "cn";
import { Bike, Clock3, MapPin, ShoppingBag, Star, Store } from "lucide-react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Awning } from "@/components/brand/awning";
import { EmptyState } from "@/components/states/empty-state";
import { storageUrl } from "@/features/ordering/images";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { hoursLine, isOpenNow } from "../hours";
import type { NearbyShop } from "../schemas";

const sorts = ["nearest", "topRated", "openNow", "freeDelivery", "fastest"] as const;
type Sort = (typeof sorts)[number];

// Each dukan without a photo gets its own signboard colour, the same every time.
const boards = [
  "bg-aisle-green",
  "bg-aisle-amber",
  "bg-aisle-ocean",
  "bg-aisle-brick",
  "bg-aisle-teal",
  "bg-aisle-plum",
] as const;
const boardFor = (id: string) =>
  boards[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % boards.length] ?? boards[0];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

function arrange(shops: NearbyShop[], sort: Sort): NearbyShop[] {
  const list = [...shops];
  const distance = (shop: NearbyShop) => shop.distance_m ?? Number.MAX_SAFE_INTEGER;
  switch (sort) {
    case "topRated":
      return list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || distance(a) - distance(b));
    case "openNow":
      return list.filter(isOpenNow).sort((a, b) => distance(a) - distance(b));
    case "freeDelivery":
      return list
        .filter((shop) => shop.is_live && shop.delivery_fee_paisa === 0)
        .sort((a, b) => distance(a) - distance(b));
    case "fastest":
      return list.sort(
        (a, b) => (a.eta_minutes ?? 999) - (b.eta_minutes ?? 999) || distance(a) - distance(b),
      );
    default:
      return list.sort((a, b) => distance(a) - distance(b));
  }
}

/**
 * Dukans near the shopper as big signboards: the shop's photo (or its own coloured board with
 * the awning), rating, then time, distance and terms in one line. Chips sort and filter at once.
 */
export function ShopDirectory({ shops }: { shops: NearbyShop[] }) {
  const t = useTranslations("storefront");
  const tHours = useTranslations("storefront.hours");
  const locale = useLocale();
  const [sort, setSort] = useState<Sort>("nearest");
  const shown = arrange(shops, sort);

  return (
    <div className="flex flex-col gap-4">
      <div
        role="radiogroup"
        aria-label={t("shops.sortLabel")}
        className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1"
      >
        {sorts.map((option) => {
          const on = option === sort;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                haptic("tap");
                setSort(option);
              }}
              className={cn(
                "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition-colors duration-150",
                on
                  ? "bg-action text-on-action shadow-glow"
                  : "border border-border bg-surface text-ink active:bg-subtle",
              )}
            >
              {t(`shops.sort.${option}`)}
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={Store} title={t("shops.noMatch")} />
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {shown.map((shop, index) => {
            const area = locale === "ur" && shop.area_name_ur ? shop.area_name_ur : shop.area_name;
            const photo = storageUrl(shop.photo_path, "shop-media");
            const closed = isOpenNow(shop) ? null : hoursLine(tHours, shop.hours);
            const km = shop.distance_m === null ? null : (shop.distance_m / 1000).toFixed(1);
            return (
              <li key={shop.id}>
                <Link
                  href={`/shops/${shop.slug}`}
                  className="group flex flex-col gap-2.5 transition-transform duration-150 ease-out active:scale-[0.99]"
                >
                  <span className="relative block aspect-[16/8] overflow-hidden rounded-[22px] shadow-raised">
                    {photo ? (
                      <Image
                        src={photo}
                        alt=""
                        fill
                        priority={index < 2}
                        sizes="(min-width: 640px) 360px, 92vw"
                        className="object-cover"
                      />
                    ) : (
                      <span
                        className={cn(
                          "absolute inset-0 flex flex-col text-on-forest",
                          boardFor(shop.id),
                        )}
                      >
                        <Awning height={16} />
                        <span className="flex flex-1 items-center gap-4 px-5">
                          <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-on-forest/15 font-heading text-2xl font-bold ring-1 ring-on-forest/25">
                            {initials(shop.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-heading text-2xl leading-tight font-bold">
                              {shop.name}
                            </span>
                            {shop.tagline ? (
                              <span className="line-clamp-2 text-sm text-on-forest/80">
                                {shop.tagline}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      </span>
                    )}
                    {shop.rating ? (
                      <span className="num absolute end-3 top-3 inline-flex items-center gap-1 rounded-full bg-surface/95 px-2.5 py-1 text-xs font-bold text-ink shadow-card">
                        <Star aria-hidden className="size-3.5 fill-awning text-awning" />
                        {shop.rating.toFixed(1)}
                        <span className="font-medium text-muted">({shop.rating_count})</span>
                      </span>
                    ) : null}
                    {!shop.is_live ? (
                      <span className="absolute start-3 top-3 rounded-full bg-awning px-2.5 py-1 text-xs font-bold text-on-awning">
                        {t("callToOrder")}
                      </span>
                    ) : closed ? (
                      <span className="num absolute start-3 top-3 rounded-full bg-awning px-2.5 py-1 text-xs font-bold text-on-awning">
                        {closed}
                      </span>
                    ) : shop.delivery_fee_paisa === 0 ? (
                      <span className="absolute start-3 top-3 rounded-full bg-mint px-2.5 py-1 text-xs font-bold text-ink">
                        {t("freeDelivery")}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-col gap-1 px-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-heading text-lg font-bold text-ink">
                        {shop.name}
                      </span>
                    </span>
                    <span className="num flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                      {shop.eta_minutes ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-primary-strong">
                          <Clock3 aria-hidden className="size-4" />
                          {t("eta", { minutes: shop.eta_minutes })}
                        </span>
                      ) : null}
                      {km ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin aria-hidden className="size-4" />
                          {t("shops.km", { km })}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1">
                        <ShoppingBag aria-hidden className="size-4" />
                        {t("shops.min", { amount: formatRs(shop.min_order_paisa) })}
                      </span>
                      {shop.delivery_fee_paisa > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <Bike aria-hidden className="size-4" />
                          {formatRs(shop.delivery_fee_paisa)}
                        </span>
                      ) : null}
                    </span>
                    {area ? <span className="truncate text-sm text-muted">{area}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
