import { HandCoins, NotebookPen, Percent, ReceiptText, Store, Truck, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { businessDay } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { PlannedStrip } from "../activity/planned";
import { first, hrefWith, oneOf, pageOf, type SearchParams } from "../core/params";
import { periodOf, periodQuery } from "../core/period";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups, settingSpecs } from "../settings/groups";
import { DownloadButton } from "../ui/download-button";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { PeriodPick } from "../ui/period-pick";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { MiniStat, Stat } from "../ui/stat";
import { Balance } from "./balance";
import { getMoney } from "./data";
import { EntrySheet } from "./entry-sheet";
import { CommissionRate } from "./rate";
import type { DukanMoney } from "./schemas";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

const path = "/admin/money";
const views = ["all", "owing", "owed"] as const;
const DUKANS_PER_PAGE = 40;
const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,1fr)_176px]";

const fits = (view: (typeof views)[number], dukan: DukanMoney) =>
  view === "all" || (view === "owing" ? dukan.balance_paisa > 0 : dukan.balance_paisa < 0);

/** What TezDukan earned, and who still has to pay whom. */
export function MoneyPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={8} />}>
      <Money searchParams={searchParams} />
    </Suspense>
  );
}

async function Money({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "money")) return <NotYourDesk />;
  const [t, params, settings] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    getSettings(),
  ]);
  const today = businessDay();
  const period = periodOf(params, today);
  const { totals, dukans, commission_bps: rate } = await getMoney(period);

  const view = oneOf(views, params.view);
  const query = first(params.q)?.trim().toLowerCase() ?? "";
  const found = dukans.filter(
    (dukan) =>
      !query ||
      [dukan.name, dukan.area, dukan.phone].some((word) => word?.toLowerCase().includes(query)),
  );
  const shown = found.filter((dukan) => fits(view, dukan));
  const page = Math.min(
    pageOf(params.page),
    Math.max(1, Math.ceil(shown.length / DUKANS_PER_PAGE)),
  );
  const rows = shown.slice((page - 1) * DUKANS_PER_PAGE, page * DUKANS_PER_PAGE);

  const nothing = { whatsapp: null, phone: null, email: null, hours: null };
  const specs = settingSpecs(t, { support: nothing, android: { code: 0, name: "", url: "" } });

  return (
    <DraftProvider groups={draftGroups(["money"], specs, settings)}>
      <AdminPage
        title={t("money.title")}
        hint={t("money.hint")}
        actions={<PeriodPick t={t} path={path} params={params} period={period} today={today} />}
      >
        <PlannedStrip kind="setting" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <Stat
            label={t("money.toCollect")}
            value={formatRs(totals.to_collect_paisa)}
            icon={HandCoins}
            colour="amber"
            href={hrefWith(path, params, { view: "owing", page: null })}
          >
            <span className="num mt-1 text-sm text-muted">
              {t("money.dukansNow", {
                count: dukans.filter((row) => row.balance_paisa > 0).length,
              })}
            </span>
          </Stat>
          <Stat
            label={t("money.toPay")}
            value={formatRs(totals.to_pay_paisa)}
            icon={Wallet}
            colour="ocean"
            href={hrefWith(path, params, { view: "owed", page: null })}
          >
            <span className="num mt-1 text-sm text-muted">
              {t("money.dukansNow", {
                count: dukans.filter((row) => row.balance_paisa < 0).length,
              })}
            </span>
          </Stat>
          <Stat
            label={t("money.commission")}
            value={formatRs(totals.commission_paisa)}
            icon={Percent}
            colour="green"
          >
            <span className="num mt-1 text-sm text-muted">
              {t("money.fromOrders", { count: totals.orders })}
            </span>
          </Stat>
          <Stat
            label={t("money.sales")}
            value={formatRs(totals.sales_paisa)}
            icon={ReceiptText}
            colour="teal"
          >
            <span className="num mt-1 text-sm text-muted">
              {t("money.inCash", { amount: formatRs(totals.cash_paisa) })}
            </span>
          </Stat>
        </div>

        <Panel>
          <dl className="grid grid-cols-2 gap-4 pt-4 sm:grid-cols-3 lg:grid-cols-5 lg:pt-5">
            <MiniStat label={t("money.received")} value={formatRs(totals.received_paisa)} />
            <MiniStat label={t("money.paidOut")} value={formatRs(totals.paid_out_paisa)} />
            <MiniStat label={t("money.coupons")} value={formatRs(totals.coupon_paisa)} />
            <MiniStat label={t("money.deliveryFees")} value={formatRs(totals.delivery_paisa)} />
            <MiniStat label={t("money.discounts")} value={formatRs(totals.discount_paisa)} />
          </dl>
        </Panel>

        <Panel
          id="rate"
          icon={Percent}
          colour="green"
          title={t("money.rate.title")}
          hint={t("money.rate.hint")}
          flush
          className="print:hidden"
        >
          <CommissionRate ownRates={dukans.filter((dukan) => dukan.rate_bps !== rate).length} />
        </Panel>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <SearchField label={t("money.search")} placeholder={t("money.search")} />
          <Segments
            label={t("catalog.viewsLabel")}
            items={views.map((item) => ({
              href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
              label: t(`money.views.${item}`),
              active: item === view,
              count: found.filter((dukan) => fits(item, dukan)).length,
            }))}
          />
          <span className="sm:ms-auto">
            <DownloadButton href={hrefWith("/admin/export/money", {}, periodQuery(period))} />
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="glass-panel rounded-xl">
            <NothingHere
              icon={view === "all" ? Store : Truck}
              title={query ? t("shops.noMatch") : t(`money.nobody.${view}`)}
              hint={query ? t("shops.noMatchHint") : undefined}
            />
          </div>
        ) : (
          <ListPanel
            label={t("money.title")}
            columns={columns}
            titles={[
              { label: t("list.dukan") },
              { label: t("money.sales"), end: true },
              { label: t("money.commission"), end: true },
              { label: t("money.received"), end: true },
              { label: t("money.balanceNow"), end: true },
              { label: "" },
            ]}
            footer={
              <Pager
                path={path}
                params={params}
                page={page}
                size={DUKANS_PER_PAGE}
                total={shown.length}
              />
            }
          >
            {rows.map((dukan) => (
              <Dukan key={dukan.id} t={t} dukan={dukan} today={today} />
            ))}
          </ListPanel>
        )}
        <RecentChanges desk="money" />
        <DraftBar />
      </AdminPage>
    </DraftProvider>
  );
}

function Dukan({ t, dukan, today }: { t: T; dukan: DukanMoney; today: string }) {
  const percent = t("describe.percent", { value: dukan.rate_bps / 100 });
  return (
    <PlainRow columns={columns}>
      <RowLink href={`/admin/shops/${dukan.id}?tab=money`}>
        <span dir="auto" className="block truncate match-parent text-base font-semibold text-ink">
          {dukan.name}
        </span>
        <span className="num block truncate text-sm text-muted">
          {dukan.area ? <bdi>{dukan.area}</bdi> : null}
          {dukan.area ? " · " : null}
          {percent}
        </span>
      </RowLink>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatRs(dukan.sales_paisa)}
        <span className="block text-sm text-muted">
          {t("list.orders", { count: dukan.orders })}
        </span>
      </span>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatRs(dukan.commission_paisa)}
      </span>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatRs(dukan.received_paisa)}
      </span>
      <Balance t={t} paisa={dukan.balance_paisa} />
      <span className="num min-w-0 text-sm text-muted lg:hidden">
        <span className="block">
          {t("money.rowSales", { amount: formatRs(dukan.sales_paisa) })}
        </span>
        <span className="block">
          {t("money.rowCommission", { amount: formatRs(dukan.commission_paisa) })}
        </span>
      </span>
      <span className="relative z-10 justify-self-end">
        <EntrySheet
          shop={{ id: dukan.id, name: dukan.name, balance: dukan.balance_paisa }}
          today={today}
          kind={dukan.balance_paisa < 0 ? "payout" : "payment"}
        >
          <NotebookPen aria-hidden strokeWidth={1.75} />
          {t("money.write")}
        </EntrySheet>
      </span>
    </PlainRow>
  );
}
