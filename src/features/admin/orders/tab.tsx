import { ShoppingBag } from "lucide-react";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { NothingHere, Pager } from "../ui/list";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { getOrders, type OrderFilter, ORDERS_PER_PAGE, orderKinds, orderViews } from "./data";
import { OrderRows } from "./rows";

/** The orders of one dukan or one distributor, on its own page. */
export async function OrdersTab({
  t,
  of,
  params,
  path,
  kinds = false,
}: {
  t: T;
  of: Pick<OrderFilter, "shop" | "org">;
  params: Params;
  path: string;
  /** A dukan sells to customers and buys from distributors: let the team pick one. */
  kinds?: boolean;
}) {
  const kind = kinds ? oneOf(orderKinds, params.kind) : undefined;
  const view = oneOf(orderViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getOrders({ ...of, kind, view, query }, page);
  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField label={t("orders.search")} placeholder={t("orders.search")} />
          {kind ? (
            <Segments
              label={t("orders.kindLabel")}
              items={orderKinds.map((item) => ({
                href: hrefWith(path, params, { kind: item === "all" ? null : item, page: null }),
                label: item === "b2b" ? t("orders.bought") : t(`orders.kind.${item}`),
                active: item === kind,
              }))}
            />
          ) : null}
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
            title={t("orders.empty")}
            hint={query ? t("shops.noMatchHint") : undefined}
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
    </>
  );
}
