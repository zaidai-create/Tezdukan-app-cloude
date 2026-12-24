import { Pencil, Tags } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { FieldGroup } from "../core/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow, RowLink } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { QuickPhoto } from "../ui/quick-photo";
import { SearchField } from "../ui/search-field";
import { AliasButton } from "./aliases";
import type { AdminBrand } from "./data";
import type { T } from "./fields";

const columns =
  "gap-x-3 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,1.6fr)_minmax(0,1.2fr)_112px_132px_56px_44px]";

const plain = (text: string) => text.toLocaleLowerCase("en");

/** Brands, A to Z. A tap on one shows its products. */
export function BrandList({
  t,
  brands,
  query,
  groups,
}: {
  t: T;
  brands: AdminBrand[];
  query: string | undefined;
  groups: FieldGroup[];
}) {
  const wanted = query ? plain(query) : null;
  const rows = wanted
    ? brands.filter((brand) =>
        [
          brand.name,
          brand.name_ur ?? "",
          brand.manufacturer ?? "",
          ...brand.aliases.map((item) => item.alias),
        ].some((word) => plain(word).includes(wanted)),
      )
    : brands;

  return (
    <>
      <SearchField label={t("catalog.searchBrands")} placeholder={t("catalog.searchBrands")} />
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere icon={Tags} title={t("catalog.empty")} hint={t("catalog.emptyHint")} />
        </div>
      ) : (
        <ListPanel
          label={t("catalog.tabs.brands")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("fields.manufacturer") },
            { label: t("list.products"), end: true },
            { label: t("names.title") },
            { label: t("catalog.shown"), end: true },
            { label: "" },
          ]}
        >
          {rows.map((brand) => (
            <PlainRow key={brand.id} columns={columns}>
              <QuickPhoto
                entity="brand"
                id={brand.id}
                field="logo_path"
                bucket="product-images"
                folder="brands"
                path={brand.logo_path}
                name={brand.name}
              />
              <RowLink href={`/admin/catalog?brand=${brand.id}`}>
                <span
                  dir="auto"
                  className="block truncate match-parent text-base font-semibold text-ink"
                >
                  {brand.name}
                </span>
                {brand.name_ur ? (
                  <span className="block truncate text-sm text-muted">
                    <bdi lang="ur">{brand.name_ur}</bdi>
                  </span>
                ) : null}
                <span className="num block truncate text-sm text-muted lg:hidden">
                  {t("catalog.productCount", { count: brand.products })}
                </span>
              </RowLink>
              <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
                {brand.manufacturer ?? "–"}
              </span>
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(brand.products)}
              </span>
              <span className="hidden lg:block">
                <AliasButton
                  name={brand.name}
                  target={{ brand_id: brand.id }}
                  aliases={brand.aliases}
                />
              </span>
              <span className="relative z-10 flex items-center justify-end gap-1">
                <EditSheet
                  entity="brand"
                  id={brand.id}
                  title={brand.name}
                  groups={groups}
                  values={brand}
                  variant="ghost"
                  size="icon"
                  className="lg:hidden"
                >
                  <Pencil aria-hidden strokeWidth={1.75} />
                  <span className="sr-only">{t("catalog.edit", { name: brand.name })}</span>
                </EditSheet>
                <LiveSwitch
                  label={t("catalog.showLabel", { name: brand.name })}
                  checked={brand.is_active}
                  kind="entity"
                  target={{ entity: "brand", id: brand.id }}
                  field="is_active"
                />
              </span>
              <EditSheet
                entity="brand"
                id={brand.id}
                title={brand.name}
                groups={groups}
                values={brand}
                variant="ghost"
                size="icon"
                className="relative z-10 hidden lg:inline-flex"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.edit", { name: brand.name })}</span>
              </EditSheet>
            </PlainRow>
          ))}
        </ListPanel>
      )}
    </>
  );
}
