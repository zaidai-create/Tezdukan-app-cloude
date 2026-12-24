import {
  BadgeCheck,
  CircleCheck,
  Clock3,
  LifeBuoy,
  type LucideIcon,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  UserPlus,
  Wallet,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, getAdminAccess, hasDesk, mayLookUp } from "../access";
import { deltaOf } from "../core/change-text";
import { dayColumns } from "../core/days";
import { oneOf, type SearchParams } from "../core/params";
import { read } from "../core/rpc";
import { getAdminBadges } from "../shell/data";
import { adminNav, groupColour, mayOpen } from "../shell/nav";
import { adminIcons } from "../shell/nav-icons";
import { Ago } from "../ui/ago";
import { Columns } from "../ui/charts";
import { NothingHere } from "../ui/list";
import { BarList, LiveDot, Spark } from "../ui/marks";
import { AdminPage, AdminPageSkeleton } from "../ui/page";
import { IconTile, Panel, type TileColour } from "../ui/panel";
import { Segments } from "../ui/segments";
import { Stat } from "../ui/stat";
import { OrderTag } from "../ui/tags";
import { AppNow } from "./app-now";
import { type OverviewRange, overviewRanges, overviewSchema } from "./schemas";

const more =
  "inline-flex h-10 items-center rounded-full px-3 text-sm font-semibold text-primary-strong transition-colors hover:bg-glass-hover";

/** The home of the panel: how the marketplace is doing, what is waiting, and what is on. */
export function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={6} />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess("/admin");
  if (!mayLookUp(access)) return <DeskHome access={access} />;

  const params = await searchParams;
  const range: OverviewRange = oneOf(overviewRanges, params.range);
  const [t, locale, data, badges] = await Promise.all([
    getTranslations("admin"),
    getLocale(),
    read("admin_overview", { p_range: range }, overviewSchema),
    getAdminBadges(),
  ]);
  const { kpis, previous, attention, totals, series } = data;
  const sales = kpis.customer_paisa + kpis.b2b_paisa;
  const orders = kpis.customer_orders + kpis.b2b_orders;

  const columns = dayColumns(series, locale, 2, (entry) => ({
    values: [entry.customer_paisa, entry.b2b_paisa],
    texts: [formatRs(entry.customer_paisa), formatRs(entry.b2b_paisa)],
  }));

  return (
    <AdminPage
      title={t("overview.title")}
      hint={t("overview.subtitle")}
      actions={
        <>
          <LiveDot label={t("overview.live")} />
          <Segments
            label={t("ranges.label")}
            items={overviewRanges.map((option) => ({
              href: option === "today" ? "/admin" : `/admin?range=${option}`,
              label: t(`ranges.${option}`),
              active: option === range,
            }))}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("kpi.sales")}
          value={formatRs(sales)}
          icon={Wallet}
          colour="green"
          delta={deltaOf(t, sales, previous.customer_paisa + previous.b2b_paisa)}
          href={hasDesk(access, "money", "people") ? "/admin/reports" : undefined}
          className="max-lg:col-span-2"
        >
          <Spark
            values={series.map((entry) => entry.customer_paisa + entry.b2b_paisa)}
            className="mt-auto pt-2"
          />
        </Stat>
        <Stat
          label={t("kpi.orders")}
          value={formatNumber(orders)}
          icon={ShoppingBag}
          colour="amber"
          delta={deltaOf(t, orders, previous.customer_orders + previous.b2b_orders)}
          href="/admin/orders"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("kpi.ordersSplit", { customer: kpis.customer_orders, stock: kpis.b2b_orders })}
          </span>
        </Stat>
        <Stat
          label={t("kpi.dukans")}
          value={formatNumber(totals.shops_live)}
          icon={Store}
          colour="ocean"
          href="/admin/shops?view=live"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("kpi.dukansOf", { total: totals.shops, orgs: totals.orgs })}
          </span>
        </Stat>
        <Stat
          label={t("kpi.newPeople")}
          value={formatNumber(kpis.new_users)}
          icon={UserPlus}
          colour="plum"
          delta={deltaOf(t, kpis.new_users, previous.new_users)}
          href="/admin/users"
          className="max-lg:col-span-2"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("kpi.peopleTotal", { total: totals.users })}
          </span>
        </Stat>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel title={t("chart.title")} className="lg:col-span-3">
          <Columns
            data={columns}
            series={[t("chart.customer"), t("chart.b2b")]}
            label={t("chart.title")}
            heading={t("chart.day")}
            empty={t("chart.empty")}
            money
          />
        </Panel>
        <div className="lg:col-span-2">
          <AppNow access={access} />
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <Panel
          title={t("feed.title")}
          flush
          className="lg:col-span-3"
          action={
            <span className="flex flex-wrap justify-end gap-x-4">
              {hasDesk(access, "orders", "support", "delivery") ? (
                <Link href="/admin/live" className={more}>
                  {t("feed.board")}
                </Link>
              ) : null}
              <Link href="/admin/orders" className={more}>
                {t("feed.all")}
              </Link>
            </span>
          }
        >
          {data.feed.length === 0 ? (
            <NothingHere icon={ShoppingBag} title={t("feed.empty")} hint={t("feed.emptyHint")} />
          ) : (
            <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
              {data.feed.map((order) => (
                <li key={`${order.kind}-${order.id}`}>
                  <Link
                    href={`/admin/orders/${order.kind}/${order.id}`}
                    className="flex min-h-16 items-center gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-glass-hover focus-visible:bg-glass-hover lg:px-5"
                  >
                    <IconTile
                      icon={order.kind === "customer" ? ShoppingBag : Truck}
                      colour={order.kind === "customer" ? "green" : "amber"}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        dir="auto"
                        className="block truncate match-parent text-base font-semibold text-ink"
                      >
                        {order.seller}
                      </span>
                      <span className="num block truncate text-sm text-muted">
                        {order.number}
                        {order.buyer ? ` · ${order.buyer}` : null}
                        {" · "}
                        <Ago value={order.created_at} />
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="num text-base font-semibold text-ink">
                        {formatRs(order.total_paisa)}
                      </span>
                      <OrderTag kind={order.kind} status={order.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="flex flex-col gap-4 lg:col-span-2">
          <Waiting attention={attention} support={badges.support} access={access} />
          <Panel title={t("top.title")} hint={t(`top.${range}`)}>
            {data.top_shops.length === 0 ? (
              <p className="py-2 text-base text-muted">{t("top.empty")}</p>
            ) : (
              <div className="-mx-2">
                <BarList
                  label={t("top.title")}
                  items={data.top_shops.map((shop) => ({
                    key: shop.id,
                    name: shop.name,
                    note: [shop.area, t("top.orders", { count: shop.orders })]
                      .filter(Boolean)
                      .join(" · "),
                    value: shop.sales_paisa,
                    text: formatRs(shop.sales_paisa),
                    href: `/admin/shops/${shop.id}`,
                  }))}
                />
              </div>
            )}
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}

type Attention = Record<
  | "pending_shops"
  | "pending_orgs"
  | "stuck_customer_orders"
  | "stuck_b2b_orders"
  | "deletion_requests",
  number
>;

/** Things someone is waiting for. Each opens the list that clears it. */
async function Waiting({
  attention,
  support,
  access,
}: {
  attention: Attention;
  /** Chats that wait for a person: the same number as beside the menu. */
  support: number;
  access: AdminAccess;
}) {
  const t = await getTranslations("admin.attention");
  const all: {
    icon: LucideIcon;
    colour: TileColour;
    label: string;
    count: number;
    href: string;
    open: boolean;
  }[] = [
    {
      icon: BadgeCheck,
      colour: "ocean",
      label: t("approvals"),
      count: attention.pending_shops + attention.pending_orgs,
      href: "/admin/approvals",
      open: hasDesk(access, "people"),
    },
    {
      icon: Clock3,
      colour: "brick",
      label: t("stuckCustomer"),
      count: attention.stuck_customer_orders,
      href: hasDesk(access, "orders", "support", "delivery")
        ? "/admin/live"
        : "/admin/orders?kind=customer&view=late",
      open: true,
    },
    {
      icon: Truck,
      colour: "amber",
      label: t("stuckB2b"),
      count: attention.stuck_b2b_orders,
      href: "/admin/orders?kind=b2b&view=late",
      open: true,
    },
    {
      icon: LifeBuoy,
      colour: "teal",
      label: t("support"),
      count: support,
      href: "/admin/support",
      open: hasDesk(access, "support"),
    },
    {
      icon: Trash2,
      colour: "plum",
      label: t("deletions"),
      count: attention.deletion_requests,
      href: "/admin/users?view=leaving",
      open: hasDesk(access, "people"),
    },
  ];
  const waiting = all.filter((item) => item.count > 0);
  return (
    <Panel title={t("title")} flush>
      {waiting.length === 0 ? (
        <p className="flex items-center gap-2.5 px-4 pb-5 text-base text-muted lg:px-5">
          <CircleCheck
            aria-hidden
            className="size-5 shrink-0 text-primary-strong"
            strokeWidth={1.75}
          />
          {t("allClear")}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
          {waiting.map((item) => {
            const body = (
              <>
                <IconTile icon={item.icon} colour={item.colour} />
                <span className="min-w-0 flex-1 text-base font-semibold text-ink">
                  {item.label}
                </span>
                <span className="num flex h-7 min-w-7 items-center justify-center rounded-full bg-danger px-2 text-sm font-bold text-on-danger">
                  {formatNumber(item.count)}
                </span>
              </>
            );
            const row = "flex min-h-16 items-center gap-3 px-4 py-2.5 lg:px-5";
            return (
              <li key={item.label}>
                {item.open ? (
                  <Link
                    href={item.href}
                    className={`${row} transition-colors outline-none hover:bg-glass-hover focus-visible:bg-glass-hover`}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={row}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** For a desk without sales figures (catalog, growth, control…): straight to the work. */
async function DeskHome({ access }: { access: AdminAccess }) {
  const t = await getTranslations("admin");
  const pages = adminNav.filter((item) => item.id !== "overview" && mayOpen(item, access.desks));
  return (
    <AdminPage
      title={t("overview.hello", { name: access.session.fullName || t("overview.friend") })}
      hint={t("overview.deskHint")}
    >
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
        {pages.map((item) => {
          const Icon = adminIcons[item.id];
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                className="glass-panel flex min-h-24 items-center gap-4 rounded-xl p-4 transition-transform duration-200 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
              >
                <span
                  aria-hidden
                  className={`flex size-12 shrink-0 items-center justify-center rounded-lg text-on-forest inset-shadow-edge ${groupColour[item.group]}`}
                >
                  <Icon className="size-6" strokeWidth={1.75} />
                </span>
                <span className="min-w-0">
                  <span className="block font-heading text-lg font-semibold text-ink">
                    {t(`nav.items.${item.id}`)}
                  </span>
                  <span className="block text-sm text-muted">{t(`nav.hints.${item.id}`)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <AppNow access={access} />
    </AdminPage>
  );
}
