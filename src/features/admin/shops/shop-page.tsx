import { cn } from "cn";
import {
  Clock3,
  ExternalLink,
  FileCheck2,
  Images,
  Pencil,
  Percent,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  TimerReset,
  Truck,
  UsersRound,
  Wallet,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { hoursLine } from "@/features/storefront/hours";
import { themeClass } from "@/features/store-design/schemas";
import { Link } from "@/i18n/navigation";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, getAdminAccess, hasDesk, mayLookUp } from "../access";
import { RecentChanges } from "../activity/list";
import { DocumentsOnDemand } from "../approvals/documents";
import { areaOptions } from "../core/areas";
import { dayColumns } from "../core/days";
import { idOf, oneOf, type SearchParams } from "../core/params";
import { AboutPanel } from "../crm/about-panel";
import { termsOf } from "../delivery/fees";
import { MoneyTab } from "../money/tab";
import { OrdersTab } from "../orders/tab";
import { ScorePanel } from "../quality/score-panel";
import { ActionButton } from "../ui/action-button";
import { Ago } from "../ui/ago";
import { Columns } from "../ui/charts";
import { ContactLinks } from "../ui/contact";
import { EditSheet } from "../ui/edit-sheet";
import { LiveSwitch } from "../ui/live-switch";
import { Note } from "../ui/note";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Facts, Panel, Row, Rows } from "../ui/panel";
import { MemberList } from "../ui/people";
import { PhoneText } from "../ui/phone-text";
import { QuickPhoto } from "../ui/quick-photo";
import { Segments } from "../ui/segments";
import { MiniStat, Stat } from "../ui/stat";
import { StatusActions } from "../ui/status-actions";
import { ApprovalTag } from "../ui/tags";
import { type AdminShop, getShop } from "./data";
import { dealFields, hoursFields, lookFields, reachFields, shopFields, type T } from "./fields";
import { ShopGallery } from "./gallery";
import { HoursList } from "./hours-list";
import { ShelfTab } from "./shelf";

type PageParams = Promise<{ id: string }>;
const tabs = ["overview", "products", "orders", "money"] as const;

/** One dukan: everything about it that the team can see, and change, in one place. */
export function ShopPage({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={5} />}>
      <Shop params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Shop({ params, searchParams }: { params: PageParams; searchParams: SearchParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/shops/${id}`);
  if (!mayLookUp(access)) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, shop, zones, query] = await Promise.all([
    getTranslations("admin"),
    getShop(id),
    areaOptions(),
    searchParams,
  ]);
  if (!shop) notFound();
  const mayEdit = hasDesk(access, "people");
  const open = tabs.filter((item) => item !== "money" || hasDesk(access, "money"));
  const tab = oneOf(open, query.tab);
  const path = `/admin/shops/${shop.id}`;

  return (
    <AdminPage
      back={{ href: "/admin/shops", label: t("shops.title") }}
      lead={
        <QuickPhoto
          entity="shop"
          id={shop.id}
          field="photo_path"
          bucket="shop-media"
          folder="platform"
          look="place"
          path={shop.photo_path}
          name={shop.name}
          disabled={!mayEdit}
          className="size-20 rounded-lg lg:size-24"
        />
      }
      title={<bdi>{shop.name}</bdi>}
      hint={
        <bdi>
          {[t(`options.kind.${shop.kind}` as "options.kind.kirana"), shop.area]
            .filter(Boolean)
            .join(" · ")}
        </bdi>
      }
      tags={<ShopTags t={t} shop={shop} />}
      actions={
        <>
          {shop.status === "approved" ? (
            <Button asChild variant="secondary">
              <a href={`/shops/${shop.slug}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden strokeWidth={1.75} />
                {t("shops.open")}
              </a>
            </Button>
          ) : null}
          {mayEdit ? (
            <>
              <StatusActions entity="shop" id={shop.id} name={shop.name} status={shop.status} />
              <EditSheet
                entity="shop"
                id={shop.id}
                title={shop.name}
                groups={shopFields(t, zones)}
                values={shop}
                variant={shop.status === "approved" ? "primary" : "secondary"}
                size="md"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                {t("catalog.editButton")}
              </EditSheet>
            </>
          ) : null}
        </>
      }
    >
      {shop.status === "suspended" || shop.status === "rejected" ? (
        <Note
          tone="danger"
          title={shop.status === "suspended" ? t("shops.pausedTitle") : t("shops.rejectedTitle")}
        >
          {shop.rejection_reason ? t("list.reason", { reason: shop.rejection_reason }) : null}
        </Note>
      ) : null}
      <Segments
        label={t("shops.sections")}
        items={open.map((item) => ({
          href: item === "overview" ? path : `${path}?tab=${item}`,
          label: t(`shops.tabs.${item}`),
          active: item === tab,
          count: item === "products" ? shop.products.all : undefined,
        }))}
      />
      {tab === "products" ? (
        <ShelfTab t={t} shop={shop} params={query} path={path} mayEdit={mayEdit} />
      ) : tab === "orders" ? (
        <OrdersTab t={t} of={{ shop: shop.id }} params={query} path={path} kinds />
      ) : tab === "money" ? (
        <MoneyTab t={t} shopId={shop.id} params={query} path={path} />
      ) : (
        <Overview t={t} shop={shop} access={access} mayEdit={mayEdit} />
      )}
    </AdminPage>
  );
}

async function ShopTags({ t, shop }: { t: T; shop: AdminShop }) {
  const hours = await getTranslations("storefront.hours");
  const { storefront } = shop;
  const line = hoursLine(hours, storefront.hours);
  return (
    <>
      <ApprovalTag status={shop.status} />
      {shop.status === "approved" ? (
        <StatusBadge tone={storefront.is_live ? "success" : "neutral"} icon={Smartphone}>
          {storefront.is_live ? t("shops.onlineTag") : t("shops.offlineTag")}
        </StatusBadge>
      ) : null}
      {storefront.is_live && line ? (
        <StatusBadge tone={storefront.hours?.open ? "neutral" : "warning"} icon={Clock3}>
          {line}
        </StatusBadge>
      ) : null}
      {shop.terms.is_featured ? (
        <StatusBadge tone="warning" icon={Star}>
          {t("shops.featured")}
        </StatusBadge>
      ) : null}
    </>
  );
}

async function Overview({
  t,
  shop,
  access,
  mayEdit,
}: {
  t: T;
  shop: AdminShop;
  access: AdminAccess;
  mayEdit: boolean;
}) {
  const locale = await getLocale();
  const { stats, rating } = shop;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("list.sales30")}
          value={formatRs(stats.sales_30d)}
          icon={Wallet}
          colour="green"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("shops.inAll", { value: formatRs(stats.sales) })}
          </span>
        </Stat>
        <Stat
          label={t("list.orders30")}
          value={formatNumber(stats.orders_30d)}
          icon={ShoppingBag}
          colour="amber"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("shops.inAll", { value: formatNumber(stats.orders) })}
            {stats.cancelled > 0 ? ` · ${t("shops.cancelled", { count: stats.cancelled })}` : null}
          </span>
        </Stat>
        <Stat
          label={t("list.rating")}
          value={rating.average === null ? "–" : rating.average.toFixed(1)}
          icon={Star}
          colour="brick"
          href={rating.count > 0 ? `/admin/reviews?shop=${shop.id}` : undefined}
        >
          <span className="num mt-1 text-sm text-muted">
            {rating.count > 0 ? t("shops.reviews", { count: rating.count }) : t("list.noRating")}
          </span>
        </Stat>
        <Stat
          label={t("shops.answers")}
          value={
            stats.accept_minutes === null
              ? "–"
              : t("describe.minutes", { value: stats.accept_minutes })
          }
          icon={TimerReset}
          colour="ocean"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("shops.customers", { count: stats.customers })}
          </span>
        </Stat>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title={t("shops.chart")}>
            <Columns
              data={dayColumns(shop.series, locale, 5, (row) => ({
                values: [row.sales_paisa],
                texts: [
                  `${formatRs(row.sales_paisa)} · ${t("list.orders", { count: row.orders })}`,
                ],
              }))}
              series={[t("kpi.sales")]}
              label={t("shops.chart")}
              heading={t("chart.day")}
              empty={t("chart.empty")}
              money
            />
          </Panel>
          <ScorePanel t={t} access={access} shop={shop} />
          <OnlineDukan t={t} shop={shop} mayEdit={mayEdit} />
          <Terms t={t} shop={shop} mayEdit={mayEdit} />
          <Look t={t} shop={shop} mayEdit={mayEdit} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Who t={t} shop={shop} />
          <AboutPanel
            t={t}
            access={access}
            subject={{ kind: "shop", id: shop.id, name: shop.name }}
          />
          <Panel icon={Store} colour="teal" title={t("shops.details")}>
            <Facts
              empty={t("describe.empty")}
              items={[
                {
                  label: t("fields.address_line"),
                  value: shop.address_line ? <bdi>{shop.address_line}</bdi> : null,
                  wide: true,
                },
                { label: t("fields.area_id"), value: shop.area ? <bdi>{shop.area}</bdi> : null },
                {
                  label: t("fields.tier"),
                  value: t(`options.tier.${shop.tier}` as "options.tier.gold"),
                },
                {
                  label: t("fields.ntn"),
                  value: shop.ntn ? <bdi className="num">{shop.ntn}</bdi> : null,
                },
                {
                  label: t("fields.strn"),
                  value: shop.strn ? <bdi className="num">{shop.strn}</bdi> : null,
                },
                { label: t("shops.since"), value: formatDate(shop.created_at) },
                {
                  label: t("fields.note"),
                  value: shop.terms.note ? <bdi>{shop.terms.note}</bdi> : null,
                  wide: true,
                },
              ]}
            />
          </Panel>
          {hasDesk(access, "people") ? (
            <Panel
              icon={FileCheck2}
              colour="plum"
              title={t("list.documents")}
              hint={t("approvals.privateHint")}
            >
              {shop.has_documents ? (
                <DocumentsOnDemand entity="shop" id={shop.id} />
              ) : (
                <p className="text-base text-muted">{t("approvals.noDocuments")}</p>
              )}
            </Panel>
          ) : null}
        </div>
      </div>
      <RecentChanges entityId={shop.id} />
    </>
  );
}

/** Whether customers can order, when it is open, and whether it comes first in the list. */
function OnlineDukan({ t, shop, mayEdit }: { t: T; shop: AdminShop; mayEdit: boolean }) {
  const { storefront, terms } = shop;
  const held = storefront.paused_reason !== null && !storefront.is_live;
  const target = { entity: "storefront", id: shop.id };
  return (
    <Panel
      icon={Smartphone}
      colour="green"
      title={t("shops.onlineDukan")}
      hint={t("shops.onlineDukanHint")}
      flush
    >
      <Rows>
        <Row
          label={t("shops.takesOrders")}
          hint={
            held
              ? storefront.paused_reason
                ? t("shops.heldBecause", { reason: storefront.paused_reason })
                : t("shops.held")
              : t("shops.takesOrdersHint")
          }
          htmlFor="is-live"
        >
          <LiveSwitch
            id="is-live"
            label={t("shops.takesOrders")}
            checked={storefront.is_live}
            kind="entity"
            target={target}
            field="is_live"
            disabled={!mayEdit || held || shop.status !== "approved"}
          />
        </Row>
        <Row stack label={t("fields.timings")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <HoursList timings={storefront.timings} />
              {Object.keys(storefront.timings).length > 0 ? (
                <p className="mt-2 text-sm text-muted">
                  {storefront.accept_orders_when_closed
                    ? t("shops.whileClosedYes")
                    : t("shops.whileClosedNo")}
                </p>
              ) : null}
            </div>
            {mayEdit ? (
              <EditSheet
                entity="storefront"
                id={shop.id}
                title={t("fields.timings")}
                hint={shop.name}
                groups={hoursFields(t)}
                values={storefront}
              >
                <Clock3 aria-hidden strokeWidth={1.75} />
                {t("shops.setHours")}
              </EditSheet>
            ) : null}
          </div>
        </Row>
        <Row label={t("shops.featuredLabel")} hint={t("shops.featuredHint")} htmlFor="is-featured">
          <LiveSwitch
            id="is-featured"
            label={t("shops.featuredLabel")}
            checked={terms.is_featured}
            kind="entity"
            target={{ entity: "terms", id: shop.id }}
            field="is_featured"
            disabled={!mayEdit}
          />
        </Row>
      </Rows>
    </Panel>
  );
}

/** What delivery costs from here and who said so; a deal for one dukan wins over everything. */
function Terms({ t, shop, mayEdit }: { t: T; shop: AdminShop; mayEdit: boolean }) {
  const { terms, storefront } = shop;
  const { now, deal } = terms;
  const hasDeal = [
    deal.delivery_fee_paisa,
    deal.free_delivery_above_paisa,
    deal.min_order_paisa,
    deal.eta_minutes,
  ].some((value) => value !== null);
  const commission = deal.commission_bps ?? terms.commission_bps;
  return (
    <Panel
      icon={Truck}
      colour="amber"
      title={t("shops.terms")}
      hint={t(`shops.termsBy.${terms.by}`)}
      flush
      action={
        mayEdit ? (
          <div className="flex flex-wrap gap-2">
            {hasDeal ? (
              <ActionButton
                variant="ghost"
                change={{
                  kind: "entity",
                  target: { entity: "terms", id: shop.id },
                  patch: {
                    delivery_fee_paisa: null,
                    free_delivery_above_paisa: null,
                    min_order_paisa: null,
                    eta_minutes: null,
                  },
                }}
              >
                {t("shops.removeDeal")}
              </ActionButton>
            ) : null}
            <EditSheet
              entity="terms"
              id={shop.id}
              title={hasDeal ? t("shops.changeDeal") : t("shops.setDeal")}
              hint={t("shops.dealHint", { name: shop.name })}
              groups={dealFields(t, termsOf(now), terms.commission_bps)}
              values={{ ...deal, note: terms.note }}
            >
              <Percent aria-hidden strokeWidth={1.75} />
              {hasDeal ? t("shops.changeDeal") : t("shops.setDeal")}
            </EditSheet>
          </div>
        ) : null
      }
    >
      <dl className="grid grid-cols-2 gap-4 px-4 pb-4 sm:grid-cols-4 lg:px-5">
        <MiniStat
          label={t("fields.delivery_fee_paisa")}
          value={now.delivery_fee_paisa === 0 ? t("shops.free") : formatRs(now.delivery_fee_paisa)}
        />
        <MiniStat
          label={t("fields.free_delivery_above_paisa")}
          value={
            now.free_delivery_above_paisa === 0
              ? t("shops.never")
              : formatRs(now.free_delivery_above_paisa)
          }
        />
        <MiniStat label={t("fields.min_order_paisa")} value={formatRs(now.min_order_paisa)} />
        <MiniStat
          label={t("fields.eta_minutes")}
          value={t("describe.minutes", { value: now.eta_minutes })}
        />
      </dl>
      <Rows>
        <Row
          label={t("shops.reach")}
          hint={
            storefront.serves_all_city
              ? t("shops.wholeCity")
              : t("shops.within", { km: formatNumber(storefront.delivery_radius_m / 1000) })
          }
        >
          {mayEdit ? (
            <EditSheet
              entity="storefront"
              id={shop.id}
              title={t("shops.reach")}
              hint={shop.name}
              groups={reachFields(t)}
              values={storefront}
              variant="ghost"
            >
              <Pencil aria-hidden strokeWidth={1.75} />
              {t("catalog.editButton")}
            </EditSheet>
          ) : null}
        </Row>
        <Row
          label={t("fields.commission_bps")}
          hint={
            deal.commission_bps === null ? t("shops.usualCommission") : t("shops.ownCommission")
          }
        >
          <span className="num font-heading text-xl font-bold text-ink">
            {t("describe.percent", { value: commission / 100 })}
          </span>
        </Row>
      </Rows>
    </Panel>
  );
}

/** How the dukan's own page looks to customers. */
function Look({ t, shop, mayEdit }: { t: T; shop: AdminShop; mayEdit: boolean }) {
  const { storefront } = shop;
  return (
    <Panel
      icon={Images}
      colour="plum"
      title={t("shops.look")}
      hint={t("shops.lookHint")}
      action={
        mayEdit ? (
          <EditSheet
            entity="storefront"
            id={shop.id}
            title={t("shops.look")}
            hint={shop.name}
            groups={lookFields(t)}
            values={storefront}
          >
            <Pencil aria-hidden strokeWidth={1.75} />
            {t("shops.words")}
          </EditSheet>
        ) : null
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <p className="mb-1.5 text-sm text-muted">{t("fields.cover_path")}</p>
          <QuickPhoto
            entity="shop"
            id={shop.id}
            field="cover_path"
            bucket="shop-media"
            folder="platform"
            look="wide"
            path={shop.cover_path}
            name={`${shop.name}: ${t("fields.cover_path")}`}
            disabled={!mayEdit}
            className={cn("w-full rounded-lg", shop.cover_path ? "aspect-[5/2]" : "h-32")}
          />
        </div>
        <Facts
          empty={t("describe.empty")}
          items={[
            {
              label: t("fields.tagline"),
              value: storefront.tagline ? <bdi>{storefront.tagline}</bdi> : null,
              wide: true,
            },
            {
              label: t("fields.announcement"),
              value: storefront.announcement ? <bdi>{storefront.announcement}</bdi> : null,
              wide: true,
            },
            {
              label: t("fields.theme"),
              value: (
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden
                    className={`size-5 rounded-full inset-shadow-edge ${themeClass[storefront.theme]}`}
                  />
                  {t(`options.theme.${storefront.theme}`)}
                </span>
              ),
            },
          ]}
        />
        <div>
          <p className="mb-2.5 text-sm text-muted">{t("shops.gallery")}</p>
          <ShopGallery
            shopId={shop.id}
            name={shop.name}
            paths={storefront.gallery_paths}
            disabled={!mayEdit}
          />
        </div>
      </div>
    </Panel>
  );
}

/** The owner, how to reach them, and everyone else who works here. */
function Who({ t, shop }: { t: T; shop: AdminShop }) {
  const { owner } = shop;
  const phone = owner?.phone ?? shop.phone;
  return (
    <Panel icon={UsersRound} colour="ocean" title={t("shops.who")} flush>
      <div className="flex flex-col gap-3 px-4 pb-4 lg:px-5">
        <div>
          <p className="text-base font-semibold text-ink">
            {owner ? (
              <Link
                href={`/admin/users/${owner.id}`}
                className="text-primary-strong hover:underline"
              >
                <bdi>{owner.name || t("users.noName")}</bdi>
              </Link>
            ) : (
              t("shops.noOwner")
            )}
          </p>
          <p className="num text-base text-muted">
            {phone ? <PhoneText phone={phone} /> : null}
            {owner?.last_seen_at ? (
              <>
                {" · "}
                {t("shops.seen")} <Ago value={owner.last_seen_at} />
              </>
            ) : null}
          </p>
          {owner ? null : <p className="mt-1 text-sm text-muted">{t("shops.noOwnerHint")}</p>}
          {owner?.blocked ? (
            <StatusBadge tone="danger" className="mt-2">
              {t("fields.blocked")}
            </StatusBadge>
          ) : null}
        </div>
        <ContactLinks phone={phone} whatsapp={shop.whatsapp} lat={shop.lat} lng={shop.lng} />
      </div>
      <MemberList members={shop.staff} empty={t("shops.noStaff")} />
    </Panel>
  );
}
