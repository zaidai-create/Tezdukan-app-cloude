import { cn } from "cn";
import { CalendarClock, Repeat, Smartphone, UserPlus, Users, Wallet } from "lucide-react";
import { peakIndex } from "@/features/shop-report/figures";
import { TIME_ZONE, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { deltaOf } from "../core/change-text";
import { stretchColumns } from "../core/days";
import { dayText, type Period } from "../core/period";
import type { T } from "../shops/fields";
import { Columns } from "../ui/charts";
import { BarList } from "../ui/marks";
import { Panel } from "../ui/panel";
import { Stat } from "../ui/stat";
import { type CustomerReport as Report, getCustomerReport } from "./data";
import { HourGrid } from "./hour-grid";

/** The first of January 2024 was a Monday. */
const weekdays = Array.from({ length: 7 }, (_, index) => {
  const day = new Date(Date.UTC(2024, 0, 1 + index, 12));
  const name = (weekday: "long" | "short") =>
    new Intl.DateTimeFormat("en-PK", { weekday, timeZone: TIME_ZONE }).format(day);
  return { long: name("long"), short: name("short") };
});
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Do customers come back, when do they order, and who opens the app. */
export async function CustomerReport({
  t,
  locale,
  period,
  area,
}: {
  t: T;
  locale: string;
  period: Period;
  area: string | null;
}) {
  const report = await getCustomerReport({ ...period, area });
  const { totals, previous, opened } = report;
  const again = share(totals.again, totals.customers);
  const busiest = peakIndex(report.grid.flat());
  const { grain, columns } = stretchColumns(report.days, locale, (days) => {
    // Several days in one column: how many a day, not the same person again and again.
    const mean = (of: (day: (typeof days)[number]) => number) =>
      Math.round(days.reduce((sum, day) => sum + of(day), 0) / Math.max(days.length, 1));
    const values = [mean((day) => day.customers), mean((day) => day.partners)];
    return { values, texts: values.map(formatNumber) };
  });

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("reports.buyers")}
          value={formatNumber(totals.customers)}
          icon={Users}
          colour="plum"
          delta={deltaOf(t, totals.customers, previous.customers)}
        />
        <Stat
          label={t("reports.fresh")}
          value={formatNumber(totals.fresh)}
          icon={UserPlus}
          colour="green"
          delta={deltaOf(t, totals.fresh, previous.fresh)}
        />
        <Stat
          label={t("reports.again")}
          value={`${again}%`}
          icon={Repeat}
          colour="teal"
          delta={deltaOf(t, again, share(previous.again, previous.customers))}
        >
          <span className="num mt-1 text-sm text-muted">
            {totals.gap_days === null
              ? t("reports.againOf", { again: totals.again, all: totals.customers })
              : t("reports.everyDays", { days: totals.gap_days })}
          </span>
        </Stat>
        <Stat
          label={t("reports.perCustomer")}
          value={formatRs(
            totals.customers > 0
              ? Math.round(totals.spent_paisa / totals.customers / 100) * 100
              : 0,
          )}
          icon={Wallet}
          colour="amber"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("reports.ordersEach", {
              count:
                totals.customers > 0 ? Math.round((totals.orders / totals.customers) * 10) / 10 : 0,
            })}
          </span>
        </Stat>
      </div>

      <Panel
        icon={CalendarClock}
        colour="ocean"
        title={t("reports.grid.title")}
        hint={t("reports.grid.hint")}
      >
        {busiest < 0 ? (
          <p className="py-2 text-base text-muted">{t("reports.clock.empty")}</p>
        ) : (
          <HourGrid
            grid={report.grid}
            days={weekdays}
            label={t("reports.grid.title")}
            idle={t("reports.grid.busiest", {
              day: weekdays[Math.floor(busiest / 24)]?.long ?? "",
              hour: `${(busiest % 24) % 12 || 12} ${busiest % 24 < 12 ? "am" : "pm"}`,
            })}
            unit={t("units.orders")}
          />
        )}
      </Panel>

      <Months t={t} months={report.months} />

      <Panel
        icon={Smartphone}
        colour="green"
        title={t(`reports.opened.${grain}`)}
        hint={
          report.counted_from
            ? t("reports.opened.since", { day: dayText(report.counted_from) })
            : t("reports.opened.none")
        }
      >
        <Columns
          data={columns}
          series={[t("reports.opened.customers"), t("reports.opened.partners")]}
          label={t(`reports.opened.${grain}`)}
          heading={t(`reports.unit.${grain}`)}
          empty={t("reports.opened.empty")}
        />
      </Panel>

      {opened.people > 0 ? (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <Panel title={t("reports.opened.on")}>
            <div className="-mx-2">
              <BarList
                label={t("reports.opened.on")}
                items={opened.platforms.map((row) => ({
                  key: row.platform,
                  name: t(`reports.kinds.${row.platform}`),
                  value: row.people,
                  text: formatNumber(row.people),
                }))}
              />
            </div>
          </Panel>
          <Panel title={t("reports.opened.versions")} hint={t("reports.opened.versionsHint")}>
            {opened.versions.length === 0 ? (
              <p className="py-2 text-base text-muted">{t("reports.opened.noAndroid")}</p>
            ) : (
              <div className="-mx-2">
                <BarList
                  label={t("reports.opened.versions")}
                  items={opened.versions.map((row) => ({
                    key: String(row.version),
                    name:
                      row.version === null
                        ? t("reports.opened.unknown")
                        : t("reports.opened.version", { version: String(row.version) }),
                    value: row.people,
                    text: formatNumber(row.people),
                  }))}
                />
              </div>
            )}
          </Panel>
        </div>
      ) : null}
    </>
  );
}

/** Everybody by the month they began, and how many of them ordered in each month since. */
function Months({ t, months }: { t: T; months: Report["months"] }) {
  const word = new Intl.DateTimeFormat("en-PK", {
    month: "short",
    year: "numeric",
    timeZone: TIME_ZONE,
  });
  const most = Math.max(...months.map((row) => row.back.length), 1);
  return (
    <Panel
      icon={Repeat}
      colour="teal"
      title={t("reports.months.title")}
      hint={t("reports.months.hint")}
    >
      {months.length === 0 ? (
        <p className="py-2 text-base text-muted">{t("reports.months.none")}</p>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <table
            className={cn(
              "num w-full border-separate border-spacing-1 text-start",
              most > 3 && "min-w-[520px]",
            )}
          >
            <thead>
              <tr className="text-xs text-muted">
                <th scope="col" className="pe-3 text-start font-normal">
                  {t("reports.months.began")}
                </th>
                <th scope="col" className="pe-3 text-end font-normal">
                  {t("reports.months.people")}
                </th>
                {Array.from({ length: most - 1 }, (_, index) => (
                  <th key={index} scope="col" className="font-normal">
                    {t("reports.months.later", { count: index + 1 })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((row) => {
                const size = row.back[0] ?? 0;
                return (
                  <tr key={row.month}>
                    <th scope="row" className="pe-3 text-start text-sm font-semibold text-ink">
                      {word.format(new Date(`${row.month}T12:00:00+05:00`))}
                    </th>
                    <td className="pe-3 text-end text-sm text-ink">{formatNumber(size)}</td>
                    {Array.from({ length: most - 1 }, (_, index) => {
                      const people = row.back[index + 1];
                      if (people === undefined) return <td key={index} />;
                      const part = share(people, size);
                      return (
                        <td
                          key={index}
                          className="relative h-10 overflow-hidden rounded-sm bg-glass-well text-center text-sm font-semibold text-ink"
                        >
                          <span
                            aria-hidden
                            className="absolute inset-0 bg-chart-1"
                            style={{ opacity: part / 220 }}
                          />
                          <span className="relative">{`${part}%`}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
