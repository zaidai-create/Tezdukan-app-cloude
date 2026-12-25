import { FileUp, Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, oneOf, type SearchParams } from "../core/params";
import { EditSheet } from "../ui/edit-sheet";
import { DownloadButton } from "../ui/download-button";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { BrandList } from "./brands";
import { CategoryList } from "./categories";
import { brandOptions, categoryOptions, getShelves } from "./data";
import { brandFields, categoryFields, productFields } from "./fields";
import { ProductList } from "./products";

const tabs = ["products", "brands", "categories"] as const;
const path = "/admin/catalog";

/** What every dukan picks its shelf from: products, brands and categories. */
export function CatalogPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={10} />}>
      <Catalog searchParams={searchParams} />
    </Suspense>
  );
}

async function Catalog({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "catalog")) return <NotYourDesk />;
  const [t, shelves, params] = await Promise.all([
    getTranslations("admin"),
    getShelves(),
    searchParams,
  ]);
  const tab = oneOf(tabs, params.tab);
  const categories = categoryOptions(shelves);
  const brands = brandOptions(shelves);
  const mains = categories.filter((option) => !option.hint);
  const query = first(params.q)?.trim() || undefined;

  const add = {
    products: {
      entity: "product",
      label: t("catalog.addProduct"),
      groups: productFields(t, categories, brands),
      goTo: `${path}/:id`,
      values: { is_active: true, category_id: first(params.category) },
    },
    brands: {
      entity: "brand",
      label: t("catalog.addBrand"),
      groups: brandFields(t),
      goTo: undefined,
      values: { is_active: true },
    },
    categories: {
      entity: "category",
      label: t("catalog.addCategory"),
      groups: categoryFields(t, mains),
      goTo: undefined,
      values: { is_active: true },
    },
  }[tab];
  // A new one joins the end of its list.
  const last = Math.max(0, ...shelves[tab === "brands" ? "brands" : "categories"].map(place)) + 1;

  return (
    <AdminPage
      title={t("catalog.title")}
      hint={t("catalog.hint")}
      actions={
        <>
          {tab === "products" ? (
            <>
              <DownloadButton href={hrefWith("/admin/export/products", params, { page: null })} />
              <Button asChild variant="secondary" size="md">
                <Link href={`${path}/upload`}>
                  <FileUp aria-hidden strokeWidth={1.75} />
                  {t("upload.button")}
                </Link>
              </Button>
            </>
          ) : null}
          <EditSheet
            key={tab}
            entity={add.entity}
            id={null}
            title={add.label}
            groups={add.groups}
            values={add.values}
            fixed={tab === "products" ? undefined : { sort_order: last }}
            goTo={add.goTo}
            variant="primary"
            size="md"
          >
            <Plus aria-hidden strokeWidth={1.75} />
            {add.label}
          </EditSheet>
        </>
      }
    >
      <Segments
        label={t("catalog.title")}
        items={tabs.map((item) => ({
          href: item === "products" ? path : `${path}?tab=${item}`,
          label: t(`catalog.tabs.${item}`),
          active: item === tab,
        }))}
      />
      {tab === "products" ? (
        <ProductList
          t={t}
          params={params}
          query={query}
          categories={categories}
          brands={brands}
          groups={add.groups}
        />
      ) : tab === "brands" ? (
        <BrandList t={t} brands={shelves.brands} query={query} groups={add.groups} />
      ) : (
        <CategoryList t={t} categories={shelves.categories} mains={mains} />
      )}
    </AdminPage>
  );
}

const place = (row: { sort_order: number }) => row.sort_order;
