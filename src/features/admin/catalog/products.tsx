import { PackageSearch, Pencil } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import type { FieldGroup, Option } from "../core/fields";
import { hrefWith, idOf, oneOf, pageOf, type Params } from "../core/params";
import { EditSheet } from "../ui/edit-sheet";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { QuickPhoto } from "../ui/quick-photo";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { getProducts, PRODUCTS_PER_PAGE, productViews } from "./data";
import type { T } from "./fields";

const path = "/admin/catalog";
const columns =
  "gap-x-3 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,2.4fr)_minmax(0,1.1fr)_96px_72px_56px_44px]";

/** The products themselves. A photo is added from the row: that is what most of them miss. */
export async function ProductList({
  t,
  params,
  query,
  categories,
  brands,
  groups,
}: {
  t: T;
  params: Params;
  query: string | undefined;
  categories: Option[];
  brands: Option[];
  groups: FieldGroup[];
}) {
  const view = oneOf(productViews, params.view);
  const page = pageOf(params.page);
  const { counts, total, rows } = await getProducts(
    { query, view, category: idOf(params.category), brand: idOf(params.brand) },
    page,
  );

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField label={t("catalog.search")} placeholder={t("catalog.search")} />
          <FilterPick param="category" label={t("fields.category_id")} options={categories} />
          <FilterPick param="brand" label={t("fields.brand_id")} options={brands} />
        </div>
        <Segments
          label={t("catalog.viewsLabel")}
          items={productViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`catalog.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "no_photo",
          }))}
        />
        {view === "no_photo" && total > 0 ? (
          <p className="px-1 text-base text-muted">{t("catalog.noPhotoHint")}</p>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={PackageSearch}
            title={view === "all" ? t("catalog.empty") : t("catalog.allDone")}
            hint={view === "all" ? t("catalog.emptyHint") : t("catalog.allDoneHint")}
          />
        </div>
      ) : (
        <ListPanel
          label={t("catalog.tabs.products")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("fields.category_id") },
            { label: t("catalog.price"), end: true },
            { label: t("catalog.dukans"), end: true },
            { label: t("catalog.shown"), end: true },
            { label: "" },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={PRODUCTS_PER_PAGE} total={total} />
          }
        >
          {rows.map((row) => (
            <PlainRow key={row.id} columns={columns}>
              <QuickPhoto
                entity="product"
                id={row.id}
                field="image_path"
                bucket="product-images"
                folder="master"
                path={row.image_path}
                name={row.name}
              />
              <RowLink href={`${path}/${row.id}`}>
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
                  <bdi>{[row.brand, row.pack_size_label].filter(Boolean).join(" · ")}</bdi>
                  {row.mrp_paisa !== null ? (
                    <span className="lg:hidden"> · {formatRs(row.mrp_paisa)}</span>
                  ) : null}
                </span>
              </RowLink>
              <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
                {row.category ?? "–"}
              </span>
              <span className="num hidden text-end text-base font-semibold text-ink lg:block">
                {row.mrp_paisa === null ? "–" : formatRs(row.mrp_paisa)}
              </span>
              <span className="num hidden text-end text-base text-muted lg:block">
                {formatNumber(row.dukans)}
              </span>
              <span className="relative z-10 flex justify-end">
                <LiveSwitch
                  label={t("catalog.showLabel", { name: row.name })}
                  checked={row.is_active}
                  kind="entity"
                  target={{ entity: "product", id: row.id }}
                  field="is_active"
                />
              </span>
              <EditSheet
                entity="product"
                id={row.id}
                title={row.name}
                groups={groups}
                values={row}
                variant="ghost"
                size="icon"
                className="relative z-10 hidden lg:inline-flex"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.edit", { name: row.name })}</span>
              </EditSheet>
            </PlainRow>
          ))}
        </ListPanel>
      )}
    </>
  );
}
