import { Plus, Warehouse } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { areaOptions } from "../core/areas";
import { first, hrefWith, oneOf, pageOf, type SearchParams } from "../core/params";
import { EditSheet } from "../ui/edit-sheet";
import { DownloadButton } from "../ui/file-buttons";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { QuickPhoto } from "../ui/quick-photo";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { ApprovalTag } from "../ui/tags";
import { getOrgs, ORGS_PER_PAGE, orgViews } from "./data";
import { orgFields } from "./fields";

const path = "/admin/distributors";
const columns =
  "gap-x-3 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[56px_minmax(0,2.2fr)_minmax(0,1.1fr)_128px_128px_128px_112px]";

/** Every distributor: who supplies the dukans, and how much of it sells. */
export function OrgsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Orgs searchParams={searchParams} />
    </Suspense>
  );
}

async function Orgs({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "people", "orders", "support", "money")) return <NotYourDesk />;
  const mayEdit = hasDesk(access, "people");
  const [t, params, zones] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    areaOptions(),
  ]);
  const view = oneOf(orgViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getOrgs({ query, view }, page);
  const filtered = Boolean(query || view !== "all");

  return (
    <AdminPage
      title={t("orgs.title")}
      hint={t("orgs.hint")}
      actions={
        <>
          {hasDesk(access, "people", "money") ? (
            <DownloadButton href={hrefWith("/admin/export/orgs", params, { page: null })} />
          ) : null}
          {mayEdit ? (
            <EditSheet
              entity="org"
              id={null}
              title={t("orgs.add")}
              hint={t("orgs.addHint")}
              groups={orgFields(t, zones)}
              values={{}}
              goTo={`${path}/:id`}
              variant="primary"
              size="md"
            >
              <Plus aria-hidden strokeWidth={1.75} />
              {t("orgs.add")}
            </EditSheet>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SearchField label={t("orgs.search")} placeholder={t("orgs.search")} />
        <Segments
          label={t("catalog.viewsLabel")}
          items={orgViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`orgs.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "pending",
          }))}
        />
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Warehouse}
            title={filtered ? t("orgs.noMatch") : t("orgs.empty")}
            hint={filtered ? t("shops.noMatchHint") : t("orgs.emptyHint")}
          />
        </div>
      ) : (
        <ListPanel
          label={t("orgs.title")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("list.distributor") },
            { label: t("fields.area_id") },
            { label: t("orgs.dukans30"), end: true },
            { label: t("shops.orders30"), end: true },
            { label: t("shops.sales30"), end: true },
            { label: t("fields.status") },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={ORGS_PER_PAGE} total={total} />
          }
        >
          {rows.map((row) => (
            <PlainRow key={row.id} columns={columns}>
              <QuickPhoto
                entity="org"
                id={row.id}
                field="logo_path"
                bucket="shop-media"
                folder="platform"
                path={row.logo_path}
                name={row.name}
                disabled={!mayEdit}
              />
              <RowLink href={`${path}/${row.id}`}>
                <span
                  dir="auto"
                  className="block truncate text-match text-base font-semibold text-ink"
                >
                  {row.name}
                </span>
                {row.area ? (
                  <span
                    dir="auto"
                    className="block truncate text-match text-sm text-muted lg:hidden"
                  >
                    {row.area}
                  </span>
                ) : null}
                <span className="num block truncate text-sm text-muted lg:hidden">
                  {t("list.orders", { count: row.orders_30d })} · {formatRs(row.sales_30d)}
                </span>
              </RowLink>
              <span dir="auto" className="hidden truncate text-match text-base text-ink lg:block">
                {row.area ?? "–"}
              </span>
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(row.dukans_30d)}
              </span>
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(row.orders_30d)}
              </span>
              <span className="num hidden text-end text-base font-semibold text-ink lg:block">
                {formatRs(row.sales_30d)}
              </span>
              <ApprovalTag status={row.status} />
            </PlainRow>
          ))}
        </ListPanel>
      )}
    </AdminPage>
  );
}
