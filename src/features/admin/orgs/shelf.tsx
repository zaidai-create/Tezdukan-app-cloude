import { PackageSearch, Pencil } from "lucide-react";
import { brandOptions, categoryOptions, getShelves } from "../catalog/data";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, Pager, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { QuickPhoto } from "../ui/quick-photo";
import { QuickValue } from "../ui/quick-value";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { type AdminOrg, getOrgShelf, ORG_SHELF_PER_PAGE, orgShelfViews } from "./data";
import { orgShelfFields } from "./fields";

const columns =
  "gap-x-3 gap-y-2.5 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,2.4fr)_minmax(0,1fr)_128px_128px_56px_44px]";

/** What this distributor sells to dukans, with the price a dukandar pays. */
export async function OrgShelfTab({
  t,
  org,
  params,
  path,
  mayEdit,
}: {
  t: T;
  org: AdminOrg;
  params: Params;
  path: string;
  mayEdit: boolean;
}) {
  const view = oneOf(orgShelfViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const [{ counts, total, rows }, shelves] = await Promise.all([
    getOrgShelf(org.id, { query, view }, page),
    mayEdit ? getShelves() : null,
  ]);
  const groups = shelves
    ? orgShelfFields(t, categoryOptions(shelves), brandOptions(shelves))
    : undefined;

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchField label={t("shelf.search")} placeholder={t("shelf.search")} />
        <Segments
          label={t("catalog.viewsLabel")}
          items={orgShelfViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`orgs.shelfViews.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
          }))}
        />
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={PackageSearch}
            title={counts.all === 0 && !query ? t("orgs.noProducts") : t("catalog.empty")}
            hint={counts.all === 0 && !query ? t("orgs.noProductsHint") : t("catalog.emptyHint")}
          />
        </div>
      ) : (
        <ListPanel
          label={t("shops.tabs.products")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("fields.category_id") },
            { label: t("orgs.trade"), end: true },
            { label: t("orgs.printed"), end: true },
            { label: t("orgs.sellsShort"), end: true },
            { label: "" },
          ]}
          footer={
            <Pager
              path={path}
              params={params}
              page={page}
              size={ORG_SHELF_PER_PAGE}
              total={total}
            />
          }
        >
          {rows.map((row) => (
            <PlainRow key={row.id} columns={columns}>
              <QuickPhoto
                entity="org_product"
                id={row.id}
                field="image_path"
                bucket="product-images"
                folder="shelf"
                path={row.image_path}
                name={row.name}
                disabled={!mayEdit}
              />
              <span className="min-w-0">
                <span
                  dir="auto"
                  className="block truncate match-parent text-base font-semibold text-ink"
                >
                  {row.name}
                </span>
                {row.name_ur ? (
                  <span className="hidden truncate text-sm text-muted lg:block">
                    <bdi lang="ur">{row.name_ur}</bdi>
                  </span>
                ) : null}
                <span dir="auto" className="num block truncate match-parent text-sm text-muted">
                  {row.pack_size_label ?? row.category}
                </span>
              </span>
              <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
                {row.category ?? "–"}
              </span>
              {/* On a phone the two prices and the pencil share a line under the name. */}
              <span className="order-last col-start-2 flex gap-2 lg:order-none lg:col-start-auto lg:contents">
                <QuickValue
                  entity="org_product"
                  id={row.id}
                  field="trade_price_paisa"
                  kind="rupees"
                  label={t("orgs.tradeOf", { name: row.name })}
                  value={row.trade_price_paisa}
                  disabled={!mayEdit}
                  className="flex-1 lg:w-full"
                />
                <QuickValue
                  entity="org_product"
                  id={row.id}
                  field="mrp_paisa"
                  kind="rupees"
                  label={t("orgs.printedOf", { name: row.name })}
                  value={row.mrp_paisa}
                  disabled={!mayEdit}
                  className="hidden lg:flex lg:w-full"
                />
              </span>
              <span className="flex justify-end">
                <LiveSwitch
                  label={t("orgs.sellsLabel", { name: row.name })}
                  checked={row.is_active}
                  kind="entity"
                  target={{ entity: "org_product", id: row.id }}
                  field="is_active"
                  disabled={!mayEdit}
                />
              </span>
              {groups ? (
                <EditSheet
                  entity="org_product"
                  id={row.id}
                  title={row.name}
                  groups={groups}
                  values={row}
                  variant="ghost"
                  size="icon"
                  className="order-last justify-self-end lg:order-none"
                >
                  <Pencil aria-hidden strokeWidth={1.75} />
                  <span className="sr-only">{t("catalog.edit", { name: row.name })}</span>
                </EditSheet>
              ) : null}
            </PlainRow>
          ))}
        </ListPanel>
      )}
    </>
  );
}
