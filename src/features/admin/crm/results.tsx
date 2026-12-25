import { CalendarCheck, Handshake, PhoneCall, Store } from "lucide-react";
import { getLocale } from "next-intl/server";
import { localName } from "@/features/ordering/labels";
import { businessDay, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { stretchColumns } from "../core/days";
import type { Params } from "../core/params";
import { periodOf } from "../core/period";
import type { T } from "../shops/fields";
import { Columns } from "../ui/charts";
import { NothingHere } from "../ui/list";
import { BarList } from "../ui/marks";
import { Panel } from "../ui/panel";
import { PeriodPick } from "../ui/period-pick";
import { Stat } from "../ui/stat";
import { getResults } from "./data";
import type { Results } from "./schemas";

const MOST_AREAS = 8;

/** What the work brought: leads, dukans gone live, how long it took and who did it. */
export async function ResultsTab({ t, params }: { t: T; params: Params }) {
  const today = businessDay();
  const period = periodOf(params, today);
  const [locale, results] = await Promise.all([getLocale(), getResults(period)]);

  const chart = (field: "made" | "live") =>
    stretchColumns(results.days, locale, (days) => {
      const count = days.reduce((sum, day) => sum + day[field], 0);
      return { values: [count], texts: [formatNumber(count)] };
    });
  const [made, live] = [chart("made"), chart("live")];

  return (
    <>
      <PeriodPick t={t} path="/admin/crm" params={params} period={period} today={today} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("crm.results.made")}
          value={formatNumber(results.made)}
          icon={Handshake}
          colour="amber"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("crm.results.openNow", { count: results.open })}
          </span>
        </Stat>
        <Stat
          label={t("crm.results.live")}
          value={formatNumber(results.live)}
          icon={Store}
          colour="green"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("crm.results.lost", { count: results.lost })}
          </span>
        </Stat>
        <Stat
          label={t("crm.results.days")}
          value={
            results.days_to_live === null
              ? "–"
              : t("reports.daysLong", { value: results.days_to_live })
          }
          icon={CalendarCheck}
          colour="ocean"
        >
          <span className="mt-1 text-sm text-pretty text-muted">{t("crm.results.daysHint")}</span>
        </Stat>
        <Stat
          label={t("crm.results.touches")}
          value={formatNumber(results.calls + results.visits)}
          icon={PhoneCall}
          colour="plum"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("crm.results.split", { calls: results.calls, visits: results.visits })}
          </span>
        </Stat>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Funnel t={t} funnel={results.funnel} />
        <Panel title={t("crm.results.sources")} hint={t("crm.results.sourcesHint")}>
          {results.sources.length === 0 ? (
            <p className="py-2 text-base text-muted">{t("crm.results.none")}</p>
          ) : (
            <div className="-mx-2">
              <BarList
                label={t("crm.results.sources")}
                items={results.sources.map((row) => ({
                  key: row.source,
                  name: t(`options.source.${row.source}`),
                  note: t("crm.results.liveOf", { live: row.live }),
                  value: row.made,
                  text: formatNumber(row.made),
                }))}
              />
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel title={t(`crm.results.madeChart.${made.grain}`)}>
          <Columns
            data={made.columns}
            series={[t("crm.results.made")]}
            label={t(`crm.results.madeChart.${made.grain}`)}
            heading={t(`reports.unit.${made.grain}`)}
            empty={t("crm.results.none")}
          />
        </Panel>
        <Panel title={t(`crm.results.liveChart.${live.grain}`)}>
          <Columns
            data={live.columns}
            series={[t("crm.results.live")]}
            label={t(`crm.results.liveChart.${live.grain}`)}
            heading={t(`reports.unit.${live.grain}`)}
            empty={t("crm.results.noneLive")}
          />
        </Panel>
      </div>

      <Team t={t} team={results.team} />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel title={t("crm.results.areas")}>
          {results.areas.length === 0 ? (
            <p className="py-2 text-base text-muted">{t("crm.results.none")}</p>
          ) : (
            <div className="-mx-2">
              <BarList
                label={t("crm.results.areas")}
                items={results.areas.slice(0, MOST_AREAS).map((row) => ({
                  key: row.area,
                  name: localName({ name: row.area, name_ur: row.area_ur }, locale),
                  note: t("crm.results.liveOf", { live: row.live }),
                  value: row.made,
                  text: formatNumber(row.made),
                }))}
              />
            </div>
          )}
        </Panel>
        <Panel title={t("crm.results.reasons")}>
          {results.reasons.length === 0 ? (
            <p className="py-2 text-base text-muted">{t("crm.results.noneLost")}</p>
          ) : (
            <div className="-mx-2">
              <BarList
                label={t("crm.results.reasons")}
                items={results.reasons.map((row) => ({
                  key: row.reason ?? "none",
                  name: row.reason
                    ? t(`options.lost_reason.${row.reason}`)
                    : t("reports.why.unsaid"),
                  value: row.count,
                  text: formatNumber(row.count),
                }))}
              />
            </div>
          )}
        </Panel>
      </div>
      {results.expected_paisa > 0 ? (
        <p className="num px-1 text-sm text-muted">
          {t("crm.results.expected", {
            count: results.open,
            amount: `\u2068${formatRs(results.expected_paisa)}\u2069`,
          })}
        </p>
      ) : null}
    </>
  );
}

/** How far the leads of this time have come: each bar is a part of the first. */
function Funnel({ t, funnel }: { t: T; funnel: Results["funnel"] }) {
  const first = funnel[0]?.count ?? 0;
  return (
    <Panel title={t("crm.results.funnel")} hint={t("crm.results.funnelHint")}>
      {first === 0 ? (
        <p className="py-2 text-base text-muted">{t("crm.results.none")}</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {funnel.map(({ stage, count }) => {
            const share = Math.round((count / first) * 100);
            return (
              <li key={stage} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-base font-semibold text-ink">
                    {t(`options.stage.${stage}`)}
                  </span>
                  <span className="num shrink-0 text-base text-ink">
                    <span className="font-semibold">{formatNumber(count)}</span>
                    <span className="ms-2 inline-block w-12 text-end text-sm text-muted">
                      <bdi dir="ltr">{share}%</bdi>
                    </span>
                  </span>
                </span>
                <span aria-hidden className="block h-3 rounded-[4px] bg-glass-well">
                  <span
                    className="block h-full rounded-[4px] bg-chart-1"
                    style={{ width: `${count > 0 ? Math.max(share, 1) : 0}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

/** Who called, who visited, and whose dukans went live. */
function Team({ t, team }: { t: T; team: Results["team"] }) {
  const heads = ["calls", "visits", "openLeads", "live", "late"] as const;
  return (
    <Panel title={t("crm.results.team")} hint={t("crm.results.teamHint")} flush>
      {team.length === 0 ? (
        <NothingHere icon={PhoneCall} title={t("crm.results.noTeam")} />
      ) : (
        <div className="overflow-x-auto border-t border-glass-line">
          <table className="w-full min-w-[560px] text-base">
            <thead>
              <tr className="text-sm text-muted">
                <th scope="col" className="px-4 py-2.5 text-start font-semibold lg:px-5">
                  {t("fields.name")}
                </th>
                {heads.map((head) => (
                  <th key={head} scope="col" className="px-3 py-2.5 text-end font-semibold">
                    {t(`crm.results.heads.${head}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-glass-line border-t border-glass-line">
              {team.map((person) => (
                <tr key={person.id}>
                  <th
                    scope="row"
                    className="max-w-52 px-4 py-3 text-start font-semibold text-ink lg:px-5"
                  >
                    <span dir="auto" className="block truncate match-parent">
                      {person.name}
                    </span>
                  </th>
                  {[person.calls, person.visits, person.open, person.live].map((value, index) => (
                    <td key={heads[index]} className="num px-3 py-3 text-end text-ink">
                      {formatNumber(value)}
                    </td>
                  ))}
                  <td
                    className={`num px-3 py-3 text-end ${person.late > 0 ? "font-semibold text-danger-ink" : "text-ink"}`}
                  >
                    {formatNumber(person.late)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
