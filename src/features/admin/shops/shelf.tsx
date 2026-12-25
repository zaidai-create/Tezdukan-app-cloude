import { PackageOpen, PackageSearch, Pencil, Undo2 } from "lucide-react";
import { hrefWith, first, oneOf, pageOf, type Params } from "../core/params";
import { brandOptions, categoryOptions, getShelves } from "../catalog/data";
import { ActionButton } from "../ui/action-button";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, Pager, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { QuickPhoto } from "../ui/quick-photo";
import { QuickValue } from "../ui/quick-value";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { type AdminShop, getShelf, SHELF_PER_PAGE, shelfViews } from "./data";
import { shelfFields, type T } from "./fields";
import { FillShelf } from "./fill-shelf";

const columns =
  "gap-x-3 gap-y-2.5 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,2.4fr)_minmax(0,1fr)_120px_96px_56px_44px]";

/** What this dukan sells. Prices and stock are changed in the row, like a sheet. */
export async function ShelfTab({
  t,
  shop,
  params,
  path,
  mayEdit,
}: {
  t: T;
  shop: AdminShop;
  params: Params;
  path: string;
  mayEdit: boolean;
}) {
  const view = oneOf(shelfViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const [{ counts, total, rows }, shelves] = await Promise.all([
    getShelf(shop.id, { query, view }, page),
    mayEdit ? getShelves() : null,
  ]);
  const groups = shelves
    ? shelfFields(t, categoryOptions(shelves), brandOptions(shelves))
    : undefined;
  const fill = shelves ? (
    <FillShelf shopId={shop.id} name={shop.name} categories={categoryOptions(shelves)} />
  ) : null;

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SearchField label={t("shelf.search")} placeholder={t("shelf.search")} />
          {fill}
        </div>
        <Segments
          label={t("catalog.viewsLabel")}
          items={shelfViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`shelf.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "out",
          }))}
        />
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={counts.all === 0 && !query ? PackageOpen : PackageSearch}
            title={counts.all === 0 && !query ? t("shelf.empty") : t("catalog.empty")}
            hint={counts.all === 0 && !query ? t("shelf.emptyHint") : t("catalog.emptyHint")}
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
            { label: t("shelf.price"), end: true },
            { label: t("shelf.stock"), end: true },
            { label: view === "removed" ? "" : t("shelf.shown"), end: true },
            { label: "" },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={SHELF_PER_PAGE} total={total} />
          }
        >
          {rows.map((row) => (
            <PlainRow key={row.id} columns={columns}>
              <QuickPhoto
                entity="shop_product"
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
                <span className="num block truncate text-sm text-muted">
                  <bdi>{row.pack_size_label ?? row.category}</bdi>
                  {row.image_path ? null : (
                    <span className="text-danger-ink"> · {t("shelf.noPhoto")}</span>
                  )}
                </span>
              </span>
              <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
                {row.category ?? "–"}
              </span>
              {/* On a phone the two boxes and the pencil share a line under the name. */}
              <span className="order-last col-start-2 flex gap-2 lg:order-none lg:col-start-auto lg:contents">
                <QuickValue
                  entity="shop_product"
                  id={row.id}
                  field="selling_price_paisa"
                  kind="rupees"
                  label={t("shelf.priceOf", { name: row.name })}
                  value={row.selling_price_paisa}
                  disabled={!mayEdit || !row.is_active}
                  className="flex-1 lg:w-full"
                />
                <span className="flex flex-1 items-center gap-2 lg:contents">
                  <span aria-hidden className="text-sm text-muted lg:hidden">
                    {t("shelf.stock")}
                  </span>
                  <QuickValue
                    entity="shop_product"
                    id={row.id}
                    field="qty_on_hand"
                    kind="number"
                    decimals={row.is_loose ? 3 : 0}
                    label={t("shelf.stockOf", { name: row.name })}
                    value={row.qty_on_hand}
                    low={row.qty_on_hand <= 0}
                    disabled={!mayEdit || !row.is_active}
                    className="min-w-0 flex-1 lg:w-full"
                  />
                </span>
              </span>
              {row.is_active ? (
                <span className="flex justify-end">
                  <LiveSwitch
                    label={t("catalog.showLabel", { name: row.name })}
                    checked={row.is_visible_online}
                    kind="entity"
                    target={{ entity: "shop_product", id: row.id }}
                    field="is_visible_online"
                    disabled={!mayEdit}
                  />
                </span>
              ) : (
                <span className="flex justify-end lg:col-span-2">
                  <ActionButton
                    variant="ghost"
                    change={{
                      kind: "entity",
                      target: { entity: "shop_product", id: row.id },
                      patch: { is_active: true },
                    }}
                    disabled={!mayEdit}
                  >
                    <Undo2 aria-hidden strokeWidth={1.75} />
                    {t("shelf.putBack")}
                  </ActionButton>
                </span>
              )}
              {row.is_active && groups ? (
                <EditSheet
                  entity="shop_product"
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
