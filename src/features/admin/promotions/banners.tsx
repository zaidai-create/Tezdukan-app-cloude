import { cn } from "cn";
import { ImagePlus, Languages, MapPin, Pencil, Plus, Store, Users } from "lucide-react";
import { getLocale } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { BannerFace, bannerCard } from "@/features/ordering/components/banner-face";
import { storageUrl } from "@/features/ordering/images";
import { Link } from "@/i18n/navigation";
import { getPlatform } from "@/lib/platform/config";
import type { Shelves } from "../catalog/data";
import type { Option } from "../core/fields";
import { EditSheet } from "../ui/edit-sheet";
import { NothingHere } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { MoveRow } from "../ui/move-row";
import { Note } from "../ui/note";
import { Panel } from "../ui/panel";
import { type AdminBanner, type BannerPlace, bannerPlaces, type Promotions } from "./data";
import { bannerFields, type T } from "./fields";
import { customerPlaces, dukanPlaces } from "./places";
import { Period, StateTag } from "./state-tag";

/** The offer cards on the two home screens, drawn exactly as the app draws them. */
export async function BannersTab({
  t,
  promotions,
  shelves,
  areas,
}: {
  t: T;
  promotions: Promotions;
  shelves: Shelves;
  areas: Option[];
}) {
  const [locale, platform] = await Promise.all([getLocale(), getPlatform()]);
  const stripOff = platform.home.sections.some(
    (section) => section.id === "banners" && !section.on,
  );
  const places: Record<BannerPlace, Option[]> = {
    customer_home: customerPlaces(t, shelves, promotions),
    dukan_home: dukanPlaces(t, shelves, promotions),
  };

  return bannerPlaces.map((place) => {
    const banners = promotions.banners.filter((banner) => banner.placement === place);
    const last = Math.max(0, ...banners.map((banner) => banner.sort_order)) + 1;
    const form = { place, areas, places: places[place] };
    const add = (
      <EditSheet
        entity="banner"
        id={null}
        title={t("promotions.addBanner")}
        hint={t(`promotions.places.${place}`)}
        groups={bannerFields(t, { ...form, isNew: true })}
        fixed={{ placement: place, sort_order: last }}
        preview="banner"
        variant="primary"
      >
        <Plus aria-hidden strokeWidth={1.75} />
        {t("promotions.addBanner")}
      </EditSheet>
    );
    return (
      <Panel
        key={place}
        icon={place === "dukan_home" ? Store : Users}
        colour={place === "dukan_home" ? "teal" : "green"}
        title={t(`promotions.places.${place}`)}
        hint={t(`promotions.placeHints.${place}`)}
        action={banners.length > 0 ? add : null}
      >
        {place === "customer_home" && stripOff ? (
          <div className="mb-4">
            <Note
              title={t("promotions.stripOff")}
              action={
                <Button asChild variant="secondary" size="sm">
                  <Link href="/admin/control#home">{t("promotions.stripOpen")}</Link>
                </Button>
              }
            >
              {t("promotions.stripOffHint")}
            </Note>
          </div>
        ) : null}
        {banners.length === 0 ? (
          <NothingHere
            icon={ImagePlus}
            title={t("promotions.noBanners")}
            hint={t("promotions.noBannersHint")}
            action={add}
            className="py-8"
          />
        ) : (
          <ul className="grid grid-cols-1 gap-x-5 gap-y-7 md:grid-cols-2 2xl:grid-cols-3">
            {banners.map((banner) => (
              <li key={banner.id} className="flex min-w-0 flex-col gap-2.5">
                <BannerPicture t={t} banner={banner} urdu={locale === "ur" || locale === "sd"} />
                <div className="flex items-center justify-between gap-3">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    <StateTag t={t} state={banner.state} />
                    <span>
                      <Period t={t} row={banner} />
                    </span>
                  </p>
                  <LiveSwitch
                    label={t("catalog.showLabel", { name: banner.title })}
                    checked={banner.is_active}
                    kind="entity"
                    target={{ entity: "banner", id: banner.id }}
                    field="is_active"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <BannerReach t={t} banner={banner} areas={areas} />
                  <span className="flex shrink-0 items-center">
                    <MoveRow entity="banner" rows={banners} id={banner.id} name={banner.title} />
                    <EditSheet
                      entity="banner"
                      id={banner.id}
                      title={t("promotions.editBanner")}
                      hint={t(`promotions.places.${place}`)}
                      groups={bannerFields(t, { ...form, isNew: false })}
                      values={banner}
                      preview="banner"
                      variant="ghost"
                      size="icon"
                    >
                      <Pencil aria-hidden strokeWidth={1.75} />
                      <span className="sr-only">{t("catalog.edit", { name: banner.title })}</span>
                    </EditSheet>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  });
}

function BannerPicture({ t, banner, urdu }: { t: T; banner: AdminBanner; urdu: boolean }) {
  return (
    <div className={cn("solid", bannerCard, banner.state !== "on" && "opacity-55 grayscale-50")}>
      <BannerFace
        title={urdu ? (banner.title_ur ?? banner.title) : banner.title}
        subtitle={urdu ? null : banner.subtitle}
        image={storageUrl(banner.image_path)}
        action={urdu ? t("promotions.buttonUr") : t("promotions.buttonEn")}
      />
    </div>
  );
}

/** Who gets to see it, and whether something is missing. */
function BannerReach({ t, banner, areas }: { t: T; banner: AdminBanner; areas: Option[] }) {
  const names = areas.filter((area) => banner.area_ids.includes(area.value));
  const where = [
    names.length === 0
      ? t("promotions.everywhere")
      : names.length <= 2
        ? names.map((area) => area.label).join(", ")
        : t("promotions.rule.areas", { count: names.length }),
    ...banner.segments.map((tier) => t(`options.tier.${tier as "silver"}`)),
  ];
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-sm text-muted">
      <span className="flex min-w-0 items-center gap-1.5">
        <MapPin aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        <span dir="auto" className="truncate match-parent">
          {where.join(" · ")}
        </span>
      </span>
      {banner.title_ur ? null : (
        <span className="flex min-w-0 items-center gap-1.5 text-awning-ink">
          <Languages aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="truncate">{t("promotions.noUrdu")}</span>
        </span>
      )}
    </span>
  );
}
