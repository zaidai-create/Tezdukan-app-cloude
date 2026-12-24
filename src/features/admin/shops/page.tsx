import { Plus, Star, Store } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk, mayLookUp } from "../access";
import { areaOptions } from "../core/areas";
import { first, hrefWith, idOf, oneOf, pageOf, type SearchParams } from "../core/params";
import { EditSheet } from "../ui/edit-sheet";
import { DownloadButton } from "../ui/download-button";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { QuickPhoto } from "../ui/quick-photo";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { ApprovalTag } from "../ui/tags";
import { getShops, SHOPS_PER_PAGE, shopSorts, shopViews } from "./data";
import { shopFields } from "./fields";

const path = "/admin/shops";
const columns =
  "gap-x-3 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,2.2fr)_minmax(0,1.1fr)_128px_128px_112px_56px]";

/** Every dukan: who runs it, how it sells, and a switch for its online orders. */
export function ShopsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={10} />}>
      <Shops searchParams={searchParams} />
    </Suspense>
  );
}

async function Shops({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!mayLookUp(access)) return <NotYourDesk />;
  const mayEdit = hasDesk(access, "people");
  const [t, params, zones, places] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    areaOptions(),
    areaOptions({ cities: true }),
  ]);
  const view = oneOf(shopViews, params.view);
  const sort = oneOf(shopSorts, params.sort);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getShops(
    { query, view, area: idOf(params.area), sort },
    page,
  );
  const filtered = Boolean(query || params.area || view !== "all");

  return (
    <AdminPage
      title={t("shops.title")}
      hint={t("shops.hint")}
      actions={
        <>
          {hasDesk(access, "people", "money") ? (
            <DownloadButton href={hrefWith("/admin/export/shops", params, { page: null })} />
          ) : null}
          {mayEdit ? (
            <EditSheet
              entity="shop"
              id={null}
              title={t("shops.add")}
              hint={t("shops.addHint")}
              groups={shopFields(t, zones)}
              values={{ kind: "kirana", tier: "silver" }}
              goTo={`${path}/:id`}
              variant="primary"
              size="md"
            >
              <Plus aria-hidden strokeWidth={1.75} />
              {t("shops.add")}
            </EditSheet>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField label={t("shops.search")} placeholder={t("shops.search")} />
          <FilterPick param="area" label={t("fields.area_id")} options={places} />
          <FilterPick
            param="sort"
            label={t("shops.sort")}
            options={shopSorts.map((item) => ({ value: item, label: t(`shops.sorts.${item}`) }))}
          />
        </div>
        <Segments
          label={t("catalog.viewsLabel")}
          items={shopViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`shops.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "pending",
          }))}
        />
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Store}
            title={filtered ? t("shops.noMatch") : t("shops.empty")}
            hint={filtered ? t("shops.noMatchHint") : t("shops.emptyHint")}
          />
        </div>
      ) : (
        <ListPanel
          label={t("shops.title")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("list.dukan") },
            { label: t("fields.area_id") },
            { label: t("shops.orders30"), end: true },
            { label: t("shops.sales30"), end: true },
            { label: t("fields.status") },
            { label: t("shops.online"), end: true },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={SHOPS_PER_PAGE} total={total} />
          }
        >
          {rows.map((row) => (
            <PlainRow key={row.id} columns={columns}>
              <QuickPhoto
                entity="shop"
                id={row.id}
                field="photo_path"
                bucket="shop-media"
                folder="platform"
                look="place"
                path={row.photo_path}
                name={row.name}
                disabled={!mayEdit}
              />
              <RowLink href={`${path}/${row.id}`}>
                <span className="flex items-center gap-1.5">
                  <span
                    dir="auto"
                    className="truncate match-parent text-base font-semibold text-ink"
                  >
                    {row.name}
                  </span>
                  {row.is_featured ? (
                    <Star
                      aria-label={t("shops.featured")}
                      className="size-4 shrink-0 fill-current text-awning"
                      strokeWidth={1.75}
                    />
                  ) : null}
                </span>
                <span className="flex min-w-0 text-sm text-muted">
                  <span dir="auto" className="max-w-full shrink-0 truncate">
                    {row.owner_name || t("shops.noOwner")}
                  </span>
                  {row.area ? (
                    <>
                      <span className="shrink-0 px-1 lg:hidden">·</span>
                      <span dir="auto" className="min-w-0 truncate lg:hidden">
                        {row.area}
                      </span>
                    </>
                  ) : null}
                </span>
                <span className="num mt-0.5 block truncate text-sm text-muted lg:hidden">
                  {t("list.orders", { count: row.orders_30d })} · {formatRs(row.sales_30d)}
                </span>
              </RowLink>
              <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
                {row.area ?? "–"}
              </span>
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(row.orders_30d)}
              </span>
              <span className="num hidden text-end text-base font-semibold text-ink lg:block">
                {formatRs(row.sales_30d)}
              </span>
              <span className="hidden lg:block">
                <ApprovalTag status={row.status} />
              </span>
              <span className="relative z-10 flex justify-end">
                {row.status === "approved" ? (
                  <LiveSwitch
                    label={t("shops.onlineLabel", { name: row.name })}
                    checked={row.is_live}
                    kind="entity"
                    target={{ entity: "storefront", id: row.id }}
                    field="is_live"
                    disabled={!mayEdit || (!row.is_live && row.paused_reason !== null)}
                  />
                ) : (
                  <span className="lg:hidden">
                    <ApprovalTag status={row.status} />
                  </span>
                )}
              </span>
            </PlainRow>
          ))}
        </ListPanel>
      )}
    </AdminPage>
  );
}
