import { cn } from "cn";
import {
  Bike,
  Clock3,
  CloudRain,
  DoorOpen,
  Megaphone,
  MessageSquareShare,
  Phone,
  ShoppingBag,
} from "lucide-react";
import Image from "next/image";
import { getLocale, getTranslations } from "next-intl/server";
import { Awning } from "@/components/brand/awning";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { storageUrl } from "@/features/ordering/images";
import { themeClass, type StorefrontDesign } from "@/features/store-design/schemas";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatRs } from "@/lib/money";
import { hoursLine, isOpenNow } from "../hours";
import type { StorefrontShop } from "../schemas";
import { RatingBadge } from "./rating-badge";

const pill = "num inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold";

/** A dukan's storefront header: signboard, delivery terms and contact. */
export async function ShopHeader({
  shop,
  design,
}: {
  shop: StorefrontShop;
  /** The dukan's own theme colour, announcement and gallery, set in "Design my store". */
  design?: StorefrontDesign;
}) {
  const theme = themeClass[design?.theme ?? "green"];
  const [t, tHours, locale] = await Promise.all([
    getTranslations("storefront"),
    getTranslations("storefront.hours"),
    getLocale(),
  ]);
  const hours = hoursLine(tHours, shop.hours);
  const area = locale === "ur" && shop.area_name_ur ? shop.area_name_ur : shop.area_name;
  const tel = telHref(shop.phone);
  const wa = whatsappHref(shop.whatsapp ?? shop.phone);

  return (
    <header className="overflow-hidden rounded-[22px] border border-border/60 bg-surface shadow-raised">
      {design?.announcement ? (
        <p
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-on-forest",
            theme,
          )}
        >
          <Megaphone aria-hidden className="size-4 shrink-0" />
          <span dir="auto">{design.announcement}</span>
        </p>
      ) : null}
      {shop.cover_path ? (
        <div className="relative aspect-[16/7] w-full bg-subtle">
          <Image
            src={storageUrl(shop.cover_path, "shop-media") ?? ""}
            alt=""
            fill
            priority
            sizes="(min-width: 1024px) 960px, 100vw"
            className="object-cover"
          />
        </div>
      ) : design ? (
        <div className={cn("relative h-24 w-full", theme)}>
          <Awning className="absolute inset-x-0 top-0" height={16} />
        </div>
      ) : (
        <Awning className="text-awning" height={16} />
      )}
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-4">
          <Avatar className="size-16 rounded-lg">
            {shop.photo_path ? (
              <AvatarImage src={storageUrl(shop.photo_path, "shop-media") ?? undefined} alt="" />
            ) : null}
            <AvatarFallback
              name={shop.name}
              className={cn("rounded-lg text-lg", design && cn(theme, "text-on-forest"))}
            />
          </Avatar>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-heading text-2xl font-bold text-ink">{shop.name}</h1>
            <p className="truncate text-sm text-muted">
              {[area, shop.address_line].filter(Boolean).join(" · ")}
            </p>
            <RatingBadge rating={shop.rating} count={shop.rating_count} className="mt-1.5" />
          </div>
        </div>
        {shop.tagline ? <p className="text-base text-ink/80">{shop.tagline}</p> : null}
        {shop.description ? (
          <p dir="auto" className="text-sm whitespace-pre-line text-muted">
            {shop.description}
          </p>
        ) : null}
        {design && design.gallery_paths.length > 0 ? (
          <div className="-mx-4 flex snap-x [scrollbar-width:none] gap-2 overflow-x-auto px-4">
            {design.gallery_paths.map((path) => (
              <span
                key={path}
                className="relative aspect-[4/3] w-40 shrink-0 snap-start overflow-hidden rounded-2xl bg-subtle"
              >
                <Image
                  src={storageUrl(path, "shop-media") ?? ""}
                  alt=""
                  fill
                  sizes="160px"
                  className="object-cover"
                />
              </span>
            ))}
          </div>
        ) : null}
        {shop.is_live ? (
          <div className="flex flex-wrap gap-1.5">
            {hours ? (
              <span
                className={cn(
                  pill,
                  isOpenNow(shop)
                    ? "bg-primary-soft text-primary-strong"
                    : "bg-awning-soft text-awning-ink",
                )}
              >
                <DoorOpen aria-hidden className="size-3.5" />
                {hours}
              </span>
            ) : null}
            {shop.eta_minutes ? (
              <span className={`${pill} bg-primary-soft text-primary-strong`}>
                <Clock3 aria-hidden className="size-3.5" />
                {t("eta", { minutes: shop.eta_minutes })}
              </span>
            ) : null}
            <span className={`${pill} bg-subtle text-ink`}>
              <Bike aria-hidden className="size-3.5" />
              {shop.delivery_fee_paisa === 0
                ? t("freeDelivery")
                : t("deliveryFee", { amount: formatRs(shop.delivery_fee_paisa) })}
            </span>
            {shop.rush_fee_paisa > 0 ? (
              <span className={`${pill} bg-awning-soft text-awning-ink`}>
                <CloudRain aria-hidden className="size-3.5" />
                {t("busyTime")}
              </span>
            ) : null}
            {shop.min_order_paisa > 0 ? (
              <span className={`${pill} bg-subtle text-ink`}>
                <ShoppingBag aria-hidden className="size-3.5" />
                {t("shop.minOrder", { amount: formatRs(shop.min_order_paisa) })}
              </span>
            ) : null}
            {shop.free_delivery_above_paisa ? (
              <span className={`${pill} bg-awning-soft text-awning-ink`}>
                {t("shop.freeAbove", { amount: formatRs(shop.free_delivery_above_paisa) })}
              </span>
            ) : null}
          </div>
        ) : null}
        {tel || wa ? (
          <div className="grid grid-cols-2 gap-2">
            {tel ? (
              <a
                href={tel}
                className="flex h-12 items-center justify-center gap-2 rounded-md bg-primary-soft font-semibold text-primary-strong"
              >
                <Phone aria-hidden className="size-5" />
                {t("call")}
              </a>
            ) : null}
            {wa ? (
              <a
                href={wa}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-12 items-center justify-center gap-2 rounded-md bg-primary-soft font-semibold text-primary-strong"
              >
                <MessageSquareShare aria-hidden className="size-5" />
                {t("whatsapp")}
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}
