import {
  EyeOff,
  ImageOff,
  Images,
  Languages,
  Package,
  Pencil,
  ScanBarcode,
  Store,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { idOf } from "../core/params";
import { EditSheet } from "../ui/edit-sheet";
import { LiveSwitch } from "../ui/live-switch";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Facts, Panel, Row, Rows } from "../ui/panel";
import { QuickPhoto } from "../ui/quick-photo";
import { MiniStat } from "../ui/stat";
import { AliasEditor } from "./aliases";
import { brandOptions, categoryOptions, getProduct, getShelves } from "./data";
import { productFields } from "./fields";
import { MorePhotos } from "./more-photos";

type PageParams = Promise<{ id: string }>;

/** One product of the master list: every dukan that sells it shows these words and this photo. */
export function ProductPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={6} />}>
      <Product params={params} />
    </Suspense>
  );
}

async function Product({ params }: { params: PageParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/catalog/${id}`);
  if (!hasDesk(access, "catalog")) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, product, shelves] = await Promise.all([
    getTranslations("admin"),
    getProduct(id),
    getShelves(),
  ]);
  if (!product) notFound();
  const { dukans } = product;
  const price =
    dukans.lowest_paisa === null || dukans.highest_paisa === null
      ? "–"
      : dukans.lowest_paisa === dukans.highest_paisa
        ? formatRs(dukans.lowest_paisa)
        : `${formatRs(dukans.lowest_paisa)} – ${formatRs(dukans.highest_paisa)}`;
  const quantity = product.net_quantity
    ? `${formatNumber(product.net_quantity)} ${product.net_unit ? t(`options.net_unit.${product.net_unit}` as "options.net_unit.g") : ""}`.trim()
    : null;

  return (
    <AdminPage
      back={{ href: "/admin/catalog", label: t("catalog.title") }}
      lead={
        <QuickPhoto
          entity="product"
          id={product.id}
          field="image_path"
          bucket="product-images"
          folder="master"
          path={product.image_path}
          name={product.name}
          className="size-24 rounded-lg lg:size-28"
        />
      }
      title={<bdi>{product.name}</bdi>}
      hint={product.name_ur ? <bdi lang="ur">{product.name_ur}</bdi> : t("catalog.noUrdu")}
      tags={
        <>
          {product.is_active ? null : (
            <StatusBadge tone="danger" icon={EyeOff}>
              {t("catalog.hiddenTag")}
            </StatusBadge>
          )}
          {product.image_path ? null : (
            <StatusBadge tone="warning" icon={ImageOff}>
              {t("catalog.noPhotoTag")}
            </StatusBadge>
          )}
        </>
      }
      actions={
        <EditSheet
          entity="product"
          id={product.id}
          title={product.name}
          groups={productFields(t, categoryOptions(shelves), brandOptions(shelves))}
          values={product}
          variant="primary"
          size="md"
        >
          <Pencil aria-hidden strokeWidth={1.75} />
          {t("catalog.editButton")}
        </EditSheet>
      }
    >
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel icon={Package} colour="teal" title={t("catalog.details")}>
            <Facts
              empty={t("describe.empty")}
              items={[
                {
                  label: t("fields.category_id"),
                  value: product.category_id ? (
                    <Link
                      href={`/admin/catalog?category=${product.category_id}`}
                      className="text-primary-strong hover:underline"
                    >
                      <bdi>{product.category}</bdi>
                    </Link>
                  ) : null,
                },
                {
                  label: t("fields.brand_id"),
                  value: product.brand_id ? (
                    <Link
                      href={`/admin/catalog?brand=${product.brand_id}`}
                      className="text-primary-strong hover:underline"
                    >
                      <bdi>{product.brand}</bdi>
                    </Link>
                  ) : null,
                },
                {
                  label: t("fields.pack_size_label"),
                  value: product.pack_size_label ? <bdi>{product.pack_size_label}</bdi> : null,
                },
                {
                  label: t("fields.mrp_paisa"),
                  value: product.mrp_paisa === null ? null : formatRs(product.mrp_paisa),
                },
              ]}
            />
            {product.description ? (
              <p className="mt-4 border-t border-glass-line pt-4 text-base text-pretty text-ink">
                <bdi>{product.description}</bdi>
              </p>
            ) : null}
          </Panel>
          <Panel
            icon={Images}
            colour="amber"
            title={t("catalog.photos")}
            hint={t("catalog.photosHint")}
          >
            <MorePhotos product={product.id} name={product.name} photos={product.photos} />
          </Panel>
          <Panel
            icon={Languages}
            colour="plum"
            title={t("names.title")}
            hint={t("names.hint")}
            id="names"
          >
            <AliasEditor target={{ master_product_id: product.id }} aliases={product.aliases} />
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel icon={Store} colour="green" title={t("catalog.sold")} flush>
            <dl className="grid grid-cols-2 gap-4 px-4 pb-4 lg:px-5">
              <MiniStat label={t("catalog.dukans")} value={formatNumber(dukans.count)} />
              <MiniStat
                label={t("catalog.distributors")}
                value={formatNumber(product.distributors)}
              />
              <div className="col-span-2">
                <MiniStat label={t("catalog.soldAt")} value={price} />
              </div>
            </dl>
            <Rows>
              <Row
                label={t("catalog.active")}
                hint={t("catalog.activeHint")}
                htmlFor="product-shown"
              >
                <LiveSwitch
                  id="product-shown"
                  label={t("catalog.active")}
                  checked={product.is_active}
                  kind="entity"
                  target={{ entity: "product", id: product.id }}
                  field="is_active"
                />
              </Row>
            </Rows>
          </Panel>
          <Panel icon={ScanBarcode} colour="ocean" title={t("catalog.more")}>
            <Facts
              empty={t("describe.empty")}
              items={[
                {
                  label: t("fields.barcode"),
                  value: product.barcode ? <bdi className="num">{product.barcode}</bdi> : null,
                },
                {
                  label: t("fields.sku"),
                  value: product.sku ? <bdi>{product.sku}</bdi> : null,
                },
                { label: t("fields.net_quantity"), value: quantity },
                {
                  label: t("fields.units_per_carton"),
                  value:
                    product.units_per_carton === null
                      ? null
                      : formatNumber(product.units_per_carton),
                },
              ]}
            />
          </Panel>
        </div>
      </div>
      <RecentChanges entityId={product.id} />
    </AdminPage>
  );
}
