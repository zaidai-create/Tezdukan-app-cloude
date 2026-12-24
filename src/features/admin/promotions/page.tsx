import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk, mayLookUp } from "../access";
import { getShelves } from "../catalog/data";
import { areaOptions } from "../core/areas";
import { first, oneOf, type SearchParams } from "../core/params";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { BannersTab } from "./banners";
import { AddCoupon, CouponsTab } from "./coupons";
import { GivenCoupons } from "./given";
import { dukanOptions, getCoupons, getPromotions } from "./data";
import { FeaturedTab, PickFeatured } from "./featured";
import { SchemesTab } from "./schemes";

const tabs = ["banners", "coupons", "featured", "schemes"] as const;
const path = "/admin/promotions";

/** What brings people in: banners, coupons, dukans shown first and wholesale offers. */
export function PromotionsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={6} />}>
      <PromotionTabs searchParams={searchParams} />
    </Suspense>
  );
}

async function PromotionTabs({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "growth")) return <NotYourDesk />;
  const [t, params, promotions, coupons, shelves, areas] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    getPromotions(),
    getCoupons(),
    getShelves(),
    areaOptions({ cities: true }),
  ]);
  const tab = oneOf(tabs, params.tab);
  const dukans = dukanOptions(promotions);
  const codes = coupons.filter((coupon) => !coupon.only_chosen);
  const given = coupons.filter((coupon) => coupon.only_chosen);
  const showGiven = tab === "coupons" && first(params.given) === "1";
  const on = {
    banners: promotions.banners.filter((banner) => banner.state === "on").length,
    coupons: codes.filter((coupon) => coupon.state === "on").length,
    featured: promotions.featured.length,
    schemes: promotions.schemes.filter((scheme) => scheme.state === "on").length,
  };

  return (
    <AdminPage
      title={t("promotions.title")}
      hint={t(`promotions.hints.${tab}`)}
      actions={
        tab === "coupons" && codes.length > 0 ? (
          <AddCoupon t={t} dukans={dukans} areas={areas} />
        ) : tab === "featured" && promotions.featured.length > 0 ? (
          <PickFeatured promotions={promotions} />
        ) : null
      }
    >
      <Segments
        label={t("promotions.title")}
        items={tabs.map((item) => ({
          href: item === "banners" ? path : `${path}?tab=${item}`,
          label: t(`promotions.tabs.${item}`),
          active: item === tab,
          count: on[item],
        }))}
      />
      {tab === "banners" ? (
        <BannersTab t={t} promotions={promotions} shelves={shelves} areas={areas} />
      ) : tab === "coupons" ? (
        <>
          {given.length > 0 ? (
            <Segments
              label={t("promotions.tabs.coupons")}
              items={[
                {
                  href: `${path}?tab=coupons`,
                  label: t("promotions.codes"),
                  active: !showGiven,
                },
                {
                  href: `${path}?tab=coupons&given=1`,
                  label: t("promotions.given"),
                  active: showGiven,
                },
              ]}
            />
          ) : null}
          {showGiven ? (
            <GivenCoupons t={t} coupons={given} mayOpen={mayLookUp(access)} />
          ) : (
            <CouponsTab t={t} coupons={codes} dukans={dukans} areas={areas} mayTell />
          )}
        </>
      ) : tab === "featured" ? (
        <FeaturedTab t={t} promotions={promotions} />
      ) : (
        <SchemesTab t={t} schemes={promotions.schemes} />
      )}
    </AdminPage>
  );
}
