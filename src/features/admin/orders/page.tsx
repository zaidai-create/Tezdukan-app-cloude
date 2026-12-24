import { ShoppingBag } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, oneOf, pageOf, type SearchParams } from "../core/params";
import { DownloadButton } from "../ui/file-buttons";
import { NothingHere, Pager } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { getOrders, orderKinds, ORDERS_PER_PAGE, orderViews } from "./data";
import { OrderRows } from "./rows";

const path = "/admin/orders";

/** Every order on TezDukan, from customers and from dukans, as it happens. */
export function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={10} />}>
      <Orders searchParams={searchParams} />
    </Suspense>
  );
}

async function Orders({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "orders", "people", "support", "money")) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const kind = oneOf(orderKinds, params.kind);
  const view = oneOf(orderViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getOrders({ kind, view, query }, page);

  return (
    <AdminPage
      title={t("orders.title")}
      hint={t("orders.hint")}
      actions={
        hasDesk(access, "orders", "money") ? (
          <DownloadButton href={hrefWith("/admin/export/orders", params, { page: null })} />
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField label={t("orders.search")} placeholder={t("orders.search")} />
          <Segments
            label={t("orders.kindLabel")}
            items={orderKinds.map((item) => ({
              href: hrefWith(path, params, { kind: item === "all" ? null : item, page: null }),
              label: t(`orders.kind.${item}`),
              active: item === kind,
            }))}
          />
        </div>
        <Segments
          label={t("catalog.viewsLabel")}
          items={orderViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`orders.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "late",
          }))}
        />
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={ShoppingBag}
            title={view === "late" ? t("orders.noneLate") : t("orders.empty")}
            hint={query ? t("shops.noMatchHint") : t("orders.emptyHint")}
          />
        </div>
      ) : (
        <OrderRows
          rows={rows}
          label={t("orders.title")}
          footer={
            <Pager path={path} params={params} page={page} size={ORDERS_PER_PAGE} total={total} />
          }
        />
      )}
    </AdminPage>
  );
}
