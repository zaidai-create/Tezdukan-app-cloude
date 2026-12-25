import { CornerDownRight, LayoutGrid, Pencil } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { Option } from "../core/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow, RowLink } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { MoveRow } from "../ui/move-row";
import { QuickPhoto } from "../ui/quick-photo";
import { AliasButton } from "./aliases";
import type { AdminCategory } from "./data";
import { categoryFields, type T } from "./fields";

const columns =
  "gap-x-3 grid-cols-[56px_minmax(0,1fr)_auto] lg:gap-x-4 lg:grid-cols-[56px_minmax(0,2fr)_112px_132px_88px_56px_44px]";

/** Aisles in the order the app shows them; the ones inside another follow it. */
export function CategoryList({
  t,
  categories,
  mains,
}: {
  t: T;
  categories: AdminCategory[];
  mains: Option[];
}) {
  if (categories.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere icon={LayoutGrid} title={t("catalog.empty")} hint={t("catalog.emptyHint")} />
      </div>
    );
  }
  const top = categories.filter((category) => category.parent_id === null);
  const rows = top.flatMap((parent) => {
    const inside = categories.filter((category) => category.parent_id === parent.id);
    return [
      { category: parent, siblings: top, hasInside: inside.length > 0 },
      ...inside.map((category) => ({ category, siblings: inside, hasInside: false })),
    ];
  });

  return (
    <>
      <p className="px-1 text-base text-muted">{t("catalog.orderHint")}</p>
      <ListPanel
        label={t("catalog.tabs.categories")}
        columns={columns}
        titles={[
          { label: "" },
          { label: t("fields.name") },
          { label: t("list.products"), end: true },
          { label: t("names.title") },
          { label: t("catalog.order") },
          { label: t("catalog.shown"), end: true },
          { label: "" },
        ]}
      >
        {rows.map(({ category, siblings, hasInside }) => {
          const edit = (className: string) => (
            <EditSheet
              entity="category"
              id={category.id}
              title={category.name}
              // One with others inside it stays a main one; nothing sits inside itself.
              groups={categoryFields(
                t,
                hasInside ? [] : mains.filter((option) => option.value !== category.id),
              )}
              values={category}
              variant="ghost"
              size="icon"
              className={className}
            >
              <Pencil aria-hidden strokeWidth={1.75} />
              <span className="sr-only">{t("catalog.edit", { name: category.name })}</span>
            </EditSheet>
          );
          return (
            <PlainRow key={category.id} columns={columns}>
              <QuickPhoto
                entity="category"
                id={category.id}
                field="image_path"
                bucket="product-images"
                folder="categories"
                path={category.image_path}
                name={category.name}
              />
              <RowLink href={`/admin/catalog?category=${category.id}`}>
                <span className="flex items-center gap-1.5 text-base font-semibold text-ink">
                  {category.parent_id ? (
                    <CornerDownRight
                      aria-hidden
                      className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                      strokeWidth={1.75}
                    />
                  ) : null}
                  <span dir="auto" className="min-w-0 truncate match-parent">
                    {category.name}
                  </span>
                </span>
                {category.name_ur ? (
                  <span className="block truncate text-sm text-muted">
                    <bdi lang="ur">{category.name_ur}</bdi>
                  </span>
                ) : null}
                <span className="num block truncate text-sm text-muted lg:hidden">
                  {t("catalog.productCount", { count: category.products })}
                </span>
              </RowLink>
              <span className="num hidden text-end text-base text-ink lg:block">
                {formatNumber(category.products)}
              </span>
              <span className="hidden lg:block">
                <AliasButton
                  name={category.name}
                  target={{ category_id: category.id }}
                  aliases={category.aliases}
                />
              </span>
              <span className="hidden lg:block">
                <MoveRow entity="category" rows={siblings} id={category.id} name={category.name} />
              </span>
              <span className="relative z-10 flex items-center justify-end gap-1">
                {edit("lg:hidden")}
                <LiveSwitch
                  label={t("catalog.showLabel", { name: category.name })}
                  checked={category.is_active}
                  kind="entity"
                  target={{ entity: "category", id: category.id }}
                  field="is_active"
                />
              </span>
              {edit("relative z-10 hidden lg:inline-flex")}
              {/* On a phone the arrows and the other names sit under the name. */}
              <span className="col-span-full flex items-center justify-between ps-[68px] lg:hidden">
                <AliasButton
                  name={category.name}
                  target={{ category_id: category.id }}
                  aliases={category.aliases}
                />
                <MoveRow entity="category" rows={siblings} id={category.id} name={category.name} />
              </span>
            </PlainRow>
          );
        })}
      </ListPanel>
    </>
  );
}
