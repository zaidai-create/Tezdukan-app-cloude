import { CalendarClock, ReceiptText, ShoppingBag, Users, Wallet } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { hourLabel, peakIndex } from "@/features/shop-report/figures";
import { Link } from "@/i18n/navigation";
import { businessDay, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, getAdminAccess, hasDesk, mayLookUp } from "../access";
import { areaOptions } from "../core/areas";
import { deltaOf } from "../core/change-text";
import { stretchColumns } from "../core/days";
import { first, hrefWith, idOf, oneOf, type Params, type SearchParams } from "../core/params";
import { addDays, dayText, daysIn, type Period, periodOf, periodQuery } from "../core/period";
import { reasonWord } from "../orders/reason";
import { Columns } from "../ui/charts";
import { DownloadButton } from "../ui/download-button";
import { PrintButton } from "../ui/file-buttons";
import { FilterPick } from "../ui/filter-pick";
import { NothingHere } from "../ui/list";
import { BarList } from "../ui/marks";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { PeriodPick } from "../ui/period-pick";
import { Segments } from "../ui/segments";
import { DeltaMark, MiniStat, Stat } from "../ui/stat";
import { CustomerReport } from "./customer-report";
import { getReport, type Report, reportLists } from "./data";
import { rankingOf } from "./lists";
import { Ranking } from "./ranking";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

const path = "/admin/reports";
const views = ["sales", "customers"] as const;
/** What a list shows before "See all". */
const SHORT = 10;

/** What sold, where, and when, against the same number of days before. */
export function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={8} />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}

async function Reports({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "money", "growth", "people")) return <NotYourDesk />;
  const [t, locale, params, places] = await Promise.all([
    getTranslations("admin"),
    getLocale(),
    searchParams,
    areaOptions({ cities: true }),
  ]);
  const today = businessDay();
  const period = periodOf(params, today);
  const area = places.find((place) => place.value === idOf(params.area));
  const view = oneOf(views, params.view);
  const before = { from: addDays(period.from, -daysIn(period)), to: addDays(period.from, -1) };
  const list = oneOf(reportLists, params.list);

  return (
    <AdminPage
      title={t("reports.title")}
      hint={t(`reports.hints.${view}`)}
      tags={
        <p className="num text-sm text-muted">
          <span className="font-semibold text-ink">
            {area ? <bdi>{area.label}</bdi> : t("reports.everywhere")}
            {" · "}
            {dayText(period.from)} – {dayText(period.to)}
          </span>{" "}
          <span className="inline-block">
            {t("reports.against", { from: dayText(before.from), to: dayText(before.to) })}
          </span>
        </p>
      }
      actions={<PeriodPick t={t} path={path} params={params} period={period} today={today} />}
    >
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Segments
          label={t("reports.title")}
          items={views.map((item) => ({
            href: hrefWith(path, params, {
              view: item === views[0] ? null : item,
              list: null,
              all: null,
            }),
            label: t(`reports.views.${item}`),
            active: item === view,
          }))}
        />
        <FilterPick param="area" label={t("fields.area_id")} options={places} />
        <span className="flex flex-wrap gap-2 sm:ms-auto">
          {view === "sales" ? (
            <DownloadButton
              href={hrefWith(
                `/admin/export/${list}`,
                {},
                { ...periodQuery(period), area: area?.value },
              )}
            />
          ) : null}
          <PrintButton />
        </span>
      </div>
      <Suspense key={view} fallback={<Waiting />}>
        {view === "customers" ? (
          <CustomerReport t={t} locale={locale} period={period} area={area?.value ?? null} />
        ) : (
          <Sales
            t={t}
            locale={locale}
            params={params}
            period={period}
            area={area?.value ?? null}
            access={access}
          />
        )}
      </Suspense>
    </AdminPage>
  );
}

const Waiting = () => <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />;

async function Sales({
  t,
  locale,
  params,
  period,
  area,
  access,
}: {
  t: T;
  locale: string;
  params: Params;
  period: Period;
  area: string | null;
  access: AdminAccess;
}) {
  const report = await getReport({ ...period, area });
  const { totals, previous } = report;
  const list = oneOf(reportLists, params.list);
  const { heads, ranks, numbered } = rankingOf(t, locale, report, list, {
    shops: mayLookUp(access),
    catalog: hasDesk(access, "catalog"),
  });
  const all = first(params.all) === "1";
  const shown = all ? ranks : ranks.slice(0, SHORT);

  const { grain, columns } = stretchColumns(report.days, locale, (days) => {
    const customers = days.reduce((sum, day) => sum + day.sales_paisa, 0);
    const stock = days.reduce((sum, day) => sum + day.b2b_paisa, 0);
    return { values: [customers, stock], texts: [formatRs(customers), formatRs(stock)] };
  });
  const back = totals.customers - totals.new_customers;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("reports.sales")}
          value={formatRs(totals.sales_paisa)}
          icon={Wallet}
          colour="green"
          delta={deltaOf(t, totals.sales_paisa, previous.sales_paisa)}
          className="max-lg:col-span-2 print:col-span-1"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("reports.deliveredCount", { count: totals.delivered })}
          </span>
        </Stat>
        <Stat
          label={t("kpi.orders")}
          value={formatNumber(totals.orders)}
          icon={ShoppingBag}
          colour="amber"
          delta={deltaOf(t, totals.orders, previous.orders)}
          className="max-lg:col-span-2 print:col-span-1"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("reports.cancelledCount", { count: totals.cancelled })}
          </span>
        </Stat>
        <Stat
          label={t("reports.average")}
          value={formatRs(totals.average_paisa)}
          icon={ReceiptText}
          colour="teal"
          delta={deltaOf(t, totals.average_paisa, previous.average_paisa)}
        />
        <Stat
          label={t("reports.customers")}
          value={formatNumber(totals.customers)}
          icon={Users}
          colour="plum"
          delta={deltaOf(t, totals.customers, previous.customers)}
        >
          <span className="num mt-1 text-sm text-muted">
            {t("reports.newAndBack", { fresh: totals.new_customers, back })}
          </span>
        </Stat>
      </div>

      <Small t={t} totals={totals} previous={previous} />

      <Panel title={t(`reports.chart.${grain}`)}>
        <Columns
          data={columns}
          series={[t("chart.customer"), t("chart.b2b")]}
          label={t(`reports.chart.${grain}`)}
          heading={t(`reports.unit.${grain}`)}
          empty={t("chart.empty")}
          money
        />
      </Panel>

      <Panel
        id="lists"
        title={t(`reports.titles.${list}`)}
        flush
        action={
          <Segments
            label={t("reports.listsLabel")}
            items={reportLists.map((item) => ({
              href: hrefWith(path, params, {
                list: item === reportLists[0] ? null : item,
                all: null,
              }),
              label: t(`reports.lists.${item}`),
              active: item === list,
            }))}
          />
        }
      >
        {ranks.length === 0 ? (
          <NothingHere icon={ShoppingBag} title={t("chart.empty")} />
        ) : (
          <>
            <Ranking
              label={t(`reports.titles.${list}`)}
              heads={heads}
              ranks={shown}
              numbered={numbered}
            />
            {ranks.length > SHORT ? (
              <Link
                href={hrefWith(path, params, { all: all ? null : 1 })}
                scroll={false}
                className="flex min-h-12 items-center justify-center border-t border-glass-line px-4 text-base font-semibold text-primary-strong transition-colors outline-none hover:bg-glass-hover focus-visible:bg-glass-hover print:hidden"
              >
                {all
                  ? t("reports.seeFirst", { count: SHORT })
                  : t("reports.seeAll", { count: ranks.length })}
              </Link>
            ) : null}
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Clock t={t} hours={report.hours} />
        <Panel title={t("reports.why.title")}>
          {report.reasons.length === 0 ? (
            <p className="py-2 text-base text-muted">{t("reports.why.none")}</p>
          ) : (
            <div className="-mx-2">
              <BarList
                label={t("reports.why.title")}
                items={report.reasons.map((row) => ({
                  key: row.reason ?? "none",
                  name: row.reason === null ? t("reports.why.unsaid") : reasonWord(t, row.reason),
                  value: row.orders,
                  text: formatNumber(row.orders),
                }))}
              />
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

/** The smaller figures: less is better for the first two. */
function Small({ t, totals, previous }: { t: T } & Pick<Report, "totals" | "previous">) {
  const minutes = totals.delivery_minutes;
  const late =
    minutes === null || previous.delivery_minutes === null
      ? null
      : deltaOf(t, minutes, previous.delivery_minutes, "down");
  const cancelled = deltaOf(t, totals.cancelled, previous.cancelled, "down");
  const stock = deltaOf(t, totals.b2b_sales_paisa, previous.b2b_sales_paisa);
  return (
    <Panel>
      <dl className="grid grid-cols-2 gap-4 pt-4 sm:grid-cols-3 lg:grid-cols-5 lg:pt-5">
        <MiniStat
          label={t("reports.deliveryTime")}
          value={minutes === null ? "–" : howLong(t, minutes)}
          hint={late ? <DeltaMark delta={late} /> : null}
        />
        <MiniStat
          label={t("reports.cancelled")}
          value={formatNumber(totals.cancelled)}
          hint={cancelled ? <DeltaMark delta={cancelled} /> : null}
        />
        <MiniStat label={t("reports.discounts")} value={formatRs(totals.discount_paisa)} />
        <MiniStat label={t("chart.b2b")} value={formatNumber(totals.b2b_orders)} />
        <MiniStat
          label={t("reports.stockSales")}
          value={formatRs(totals.b2b_sales_paisa)}
          hint={stock ? <DeltaMark delta={stock} /> : null}
        />
      </dl>
    </Panel>
  );
}

/** "45 minutes", "3.5 hours" or "2 days": as a person would say it. */
function howLong(t: T, minutes: number): string {
  if (minutes < 90) return t("describe.minutes", { value: minutes });
  if (minutes < 48 * 60) return t("reports.hoursLong", { value: Math.round(minutes / 6) / 10 });
  return t("reports.daysLong", { value: Math.round(minutes / 144) / 10 });
}

/** Orders in each hour of the day: when riders and the counter are needed. */
function Clock({ t, hours }: { t: T; hours: number[] }) {
  const peak = peakIndex(hours);
  return (
    <Panel
      icon={CalendarClock}
      colour="ocean"
      title={t("reports.clock.title")}
      hint={peak < 0 ? undefined : t("reports.clock.busiest", { hour: hourLabel(peak) })}
    >
      <Columns
        data={hours.map((orders, hour) => ({
          key: String(hour),
          label: `${hourLabel(hour)} – ${hourLabel(hour + 1)}`,
          tick: hour % 4 === 0 ? hourLabel(hour) : "",
          values: [orders],
          texts: [formatNumber(orders)],
        }))}
        series={[t("kpi.orders")]}
        label={t("reports.clock.title")}
        heading={t("reports.clock.hour")}
        empty={t("reports.clock.empty")}
      />
    </Panel>
  );
}
