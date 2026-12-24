import { cn } from "cn";
import {
  FileCheck2,
  Images,
  MapPinned,
  Pencil,
  ShoppingBag,
  Star,
  Store,
  Truck,
  UsersRound,
  Wallet,
  Warehouse,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { themeClass } from "@/features/store-design/schemas";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, getAdminAccess, hasDesk, mayLookUp } from "../access";
import { RecentChanges } from "../activity/list";
import { DocumentsOnDemand } from "../approvals/documents";
import { areaOptions } from "../core/areas";
import { dayColumns } from "../core/days";
import type { Option } from "../core/fields";
import { idOf, oneOf, type SearchParams } from "../core/params";
import { AboutPanel } from "../crm/about-panel";
import { OrdersTab } from "../orders/tab";
import type { T } from "../shops/fields";
import { Columns } from "../ui/charts";
import { ContactLinks } from "../ui/contact";
import { EditSheet } from "../ui/edit-sheet";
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
import { type AdminOrg, getOrg } from "./data";
import { orgFields, orgLookFields, orgTermFields } from "./fields";
import { OrgShelfTab } from "./shelf";

type PageParams = Promise<{ id: string }>;
const tabs = ["overview", "products", "orders"] as const;

/** One distributor: what it sells, to whom it delivers, and who runs it. */
export function OrgPage({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={5} />}>
      <Org params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Org({ params, searchParams }: { params: PageParams; searchParams: SearchParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/distributors/${id}`);
  if (!mayLookUp(access)) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, org, zones, query] = await Promise.all([
    getTranslations("admin"),
    getOrg(id),
    areaOptions(),
    searchParams,
  ]);
  if (!org) notFound();
  const mayEdit = hasDesk(access, "people");
  const tab = oneOf(tabs, query.tab);
  const path = `/admin/distributors/${org.id}`;

  return (
    <AdminPage
      back={{ href: "/admin/distributors", label: t("orgs.title") }}
      lead={
        <QuickPhoto
          entity="org"
          id={org.id}
          field="logo_path"
          bucket="shop-media"
          folder="platform"
          path={org.logo_path}
          name={org.name}
          disabled={!mayEdit}
          className="size-20 rounded-lg lg:size-24"
        />
      }
      title={<bdi>{org.name}</bdi>}
      hint={org.area ? <bdi>{org.area}</bdi> : null}
      tags={<ApprovalTag status={org.status} />}
      actions={
        mayEdit ? (
          <>
            <StatusActions entity="org" id={org.id} name={org.name} status={org.status} />
            <EditSheet
              entity="org"
              id={org.id}
              title={org.name}
              groups={orgFields(t, zones)}
              values={org}
              variant={org.status === "approved" ? "primary" : "secondary"}
              size="md"
            >
              <Pencil aria-hidden strokeWidth={1.75} />
              {t("catalog.editButton")}
            </EditSheet>
          </>
        ) : null
      }
    >
      {org.status === "suspended" || org.status === "rejected" ? (
        <Note
          tone="danger"
          title={org.status === "suspended" ? t("orgs.pausedTitle") : t("orgs.rejectedTitle")}
        >
          {org.rejection_reason ? t("list.reason", { reason: org.rejection_reason }) : null}
        </Note>
      ) : null}
      <Segments
        label={t("shops.sections")}
        items={tabs.map((item) => ({
          href: item === "overview" ? path : `${path}?tab=${item}`,
          label: t(`shops.tabs.${item}`),
          active: item === tab,
          count: item === "products" ? org.products.all : undefined,
        }))}
      />
      {tab === "products" ? (
        <OrgShelfTab t={t} org={org} params={query} path={path} mayEdit={mayEdit} />
      ) : tab === "orders" ? (
        <OrdersTab t={t} of={{ org: org.id }} params={query} path={path} />
      ) : (
        <Overview t={t} access={access} org={org} zones={zones} mayEdit={mayEdit} />
      )}
    </AdminPage>
  );
}

async function Overview({
  t,
  access,
  org,
  zones,
  mayEdit,
}: {
  t: T;
  access: AdminAccess;
  org: AdminOrg;
  zones: Option[];
  mayEdit: boolean;
}) {
  const locale = await getLocale();
  const { stats } = org;
  const served = zones.filter((zone) => org.served_area_ids.includes(zone.value));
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
        <Stat label={t("orgs.dukans")} value={formatNumber(org.dukans)} icon={Store} colour="teal">
          <span className="mt-1 text-sm text-muted">{t("orgs.dukansHint")}</span>
        </Stat>
        <Stat
          label={t("list.rating")}
          value={stats.rating === null ? "–" : stats.rating.toFixed(1)}
          icon={Star}
          colour="brick"
        >
          <span className="mt-1 text-sm text-muted">
            {stats.rating === null ? t("list.noRating") : t("orgs.ratingHint")}
          </span>
        </Stat>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title={t("shops.chart")}>
            <Columns
              data={dayColumns(org.series, locale, 5, (row) => ({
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
          <Panel
            icon={Truck}
            colour="amber"
            title={t("orgs.terms")}
            hint={t("orgs.termsHint")}
            flush
            action={
              mayEdit ? (
                <EditSheet
                  entity="org"
                  id={org.id}
                  title={t("orgs.terms")}
                  hint={org.name}
                  groups={orgTermFields(t, zones)}
                  values={org}
                >
                  <Pencil aria-hidden strokeWidth={1.75} />
                  {t("catalog.editButton")}
                </EditSheet>
              ) : null
            }
          >
            <dl className="grid grid-cols-2 gap-4 px-4 pb-4 sm:grid-cols-3 lg:px-5">
              <MiniStat label={t("fields.min_order_paisa")} value={formatRs(org.min_order_paisa)} />
              <MiniStat
                label={t("fields.delivery_fee_paisa")}
                value={
                  org.delivery_fee_paisa === 0 ? t("shops.free") : formatRs(org.delivery_fee_paisa)
                }
              />
              <MiniStat
                label={t("fields.free_delivery_above_paisa")}
                value={
                  org.free_delivery_above_paisa === 0
                    ? t("shops.never")
                    : formatRs(org.free_delivery_above_paisa)
                }
              />
            </dl>
            <Rows>
              <Row icon={MapPinned} colour="teal" label={t("fields.served_area_ids")} stack>
                <p className="text-base text-ink">
                  {served.length === 0 ? (
                    t("orgs.everywhere")
                  ) : (
                    <bdi>{served.map((zone) => zone.label).join(", ")}</bdi>
                  )}
                </p>
              </Row>
            </Rows>
          </Panel>
          <Panel
            icon={Images}
            colour="plum"
            title={t("orgs.look")}
            hint={t("orgs.lookHint")}
            action={
              mayEdit ? (
                <EditSheet
                  entity="org"
                  id={org.id}
                  title={t("orgs.look")}
                  hint={org.name}
                  groups={orgLookFields(t)}
                  values={org}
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
                  entity="org"
                  id={org.id}
                  field="cover_path"
                  bucket="shop-media"
                  folder="platform"
                  look="wide"
                  path={org.cover_path}
                  name={`${org.name}: ${t("fields.cover_path")}`}
                  disabled={!mayEdit}
                  className={cn("w-full rounded-lg", org.cover_path ? "aspect-[5/2]" : "h-32")}
                />
              </div>
              <Facts
                empty={t("describe.empty")}
                items={[
                  {
                    label: t("fields.description"),
                    value: org.description ? <bdi>{org.description}</bdi> : null,
                    wide: true,
                  },
                  {
                    label: t("fields.theme"),
                    value: (
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden
                          className={`size-5 rounded-full inset-shadow-edge ${themeClass[org.theme]}`}
                        />
                        {t(`options.theme.${org.theme}`)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel icon={UsersRound} colour="ocean" title={t("orgs.who")} flush>
            <div className="flex flex-col gap-3 px-4 pb-4 lg:px-5">
              {org.phone ? (
                <p className="text-base font-semibold text-ink">
                  <PhoneText phone={org.phone} />
                </p>
              ) : null}
              <ContactLinks phone={org.phone} lat={org.lat} lng={org.lng} />
            </div>
            <MemberList members={org.members} empty={t("orgs.noMembers")} />
          </Panel>
          <AboutPanel t={t} access={access} subject={{ kind: "org", id: org.id, name: org.name }} />
          <Panel icon={Warehouse} colour="teal" title={t("shops.details")}>
            <Facts
              empty={t("describe.empty")}
              items={[
                {
                  label: t("fields.address_line"),
                  value: org.address_line ? <bdi>{org.address_line}</bdi> : null,
                  wide: true,
                },
                {
                  label: t("fields.legal_name"),
                  value: org.legal_name ? <bdi>{org.legal_name}</bdi> : null,
                  wide: true,
                },
                {
                  label: t("fields.email"),
                  value: org.email ? <bdi>{org.email}</bdi> : null,
                  wide: true,
                },
                {
                  label: t("fields.ntn"),
                  value: org.ntn ? <bdi className="num">{org.ntn}</bdi> : null,
                },
                {
                  label: t("fields.strn"),
                  value: org.strn ? <bdi className="num">{org.strn}</bdi> : null,
                },
                { label: t("shops.since"), value: formatDate(org.created_at) },
              ]}
            />
          </Panel>
          {mayEdit ? (
            <Panel
              icon={FileCheck2}
              colour="plum"
              title={t("list.documents")}
              hint={t("approvals.privateHint")}
            >
              {org.has_documents ? (
                <DocumentsOnDemand entity="org" id={org.id} />
              ) : (
                <p className="text-base text-muted">{t("approvals.noDocuments")}</p>
              )}
            </Panel>
          ) : null}
        </div>
      </div>
      <RecentChanges entityId={org.id} />
    </>
  );
}
