import { BellRing, PackageCheck, Star, Store, Timer } from "lucide-react";
import { getLocale } from "next-intl/server";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { localName } from "@/features/ordering/labels";
import { storageUrl } from "@/features/ordering/images";
import {
  type Score,
  type ScoreRule,
  scoreParts,
  scoreWeights,
  weakestPart,
} from "@/features/shop-report/score";
import { bandTone } from "@/features/shop-report/score-card";
import { businessDay, formatNumber } from "@/lib/format";
import { type AdminAccess, hasDesk } from "../access";
import { areaOptions } from "../core/areas";
import { deltaOf } from "../core/change-text";
import { hrefWith, idOf, oneOf, type Params } from "../core/params";
import { periodOf } from "../core/period";
import type { T } from "../shops/fields";
import { DownloadButton } from "../ui/download-button";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, PlainRow, RowLink } from "../ui/list";
import { Panel } from "../ui/panel";
import { PeriodPick } from "../ui/period-pick";
import { Segments } from "../ui/segments";
import { type Delta, DeltaMark, Stat } from "../ui/stat";
import { bandViews, getScorecards, type ScoreRow, scoreSorts, sorted } from "./data";

const path = "/admin/quality";
const columns =
  "lg:gap-x-5 lg:grid-cols-[minmax(0,2.2fr)_132px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_64px]";

const percent = (t: T, share: number | null) =>
  share === null ? "–" : t("describe.percent", { value: Math.round(share * 100) });
const minutes = (t: T, value: number | null) =>
  value === null ? "–" : t("quality.minutes", { value });

/** A share moved by so many points: 90% to 93% is "3 points", not "3% up". */
function points(t: T, now: number | null, before: number | null): Delta | null {
  if (now === null || before === null) return null;
  const moved = Math.round(now) - Math.round(before);
  if (moved === 0) return { text: t("change.same"), way: "same" };
  return {
    text: t("quality.points", { count: Math.abs(moved) }),
    way: moved > 0 ? "up" : "down",
  };
}
const share = (value: number | null) => (value === null ? null : value * 100);

/** Every dukan with orders in the chosen days, the ones that need a call first. */
export async function DukansTab({
  t,
  params,
  access,
}: {
  t: T;
  params: Params;
  access: AdminAccess;
}) {
  const today = businessDay();
  // A score wants a month of orders; the first days of a month would judge on two of them.
  const period = periodOf(
    params.period || params.from ? params : { ...params, period: "days30" },
    today,
  );
  const places = await areaOptions({ cities: true });
  const area = places.find((place) => place.value === idOf(params.area));
  const [locale, cards] = await Promise.all([
    getLocale(),
    getScorecards({ ...period, area: area?.value ?? null }),
  ]);
  const { rows, totals, previous, rule } = cards;
  const view = oneOf(bandViews, params.view);
  const sort = oneOf(scoreSorts, params.sort);
  const shown = sorted(
    rows.filter((row) => view === "all" || row.band === view),
    sort,
  );
  const lost = totals.rejected + totals.missed + totals.dropped;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <PeriodPick t={t} path={path} params={params} period={period} today={today} />
        <FilterPick param="area" label={t("fields.area_id")} options={places} />
        {hasDesk(access, "people", "orders", "crm") ? (
          <span className="ms-auto">
            <DownloadButton
              href={hrefWith(
                "/admin/export/scores",
                {},
                { from: period.from, to: period.to, area: area?.value },
              )}
            />
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("quality.kept")}
          value={percent(t, totals.kept_share)}
          icon={PackageCheck}
          colour="green"
          delta={points(t, share(totals.kept_share), share(previous.kept_share))}
        >
          <span className="num mt-1 text-sm text-muted">{t("quality.lost", { count: lost })}</span>
        </Stat>
        <Stat
          label={t("quality.inTime")}
          value={percent(t, totals.time_share)}
          icon={Timer}
          colour="amber"
          delta={points(t, share(totals.time_share), share(previous.time_share))}
        >
          <span className="num mt-1 text-sm text-muted">
            {t("quality.usual", { value: totals.door_minutes ?? 0 })}
          </span>
        </Stat>
        <Stat
          label={t("quality.answer")}
          value={minutes(t, totals.answer_minutes)}
          icon={BellRing}
          colour="ocean"
          delta={
            totals.answer_minutes === null
              ? null
              : deltaOf(t, totals.answer_minutes, previous.answer_minutes ?? 0, "down")
          }
        >
          <span className="num mt-1 text-sm text-muted">
            {t("quality.missed", { count: totals.missed })}
          </span>
        </Stat>
        <Stat
          label={t("quality.stars")}
          value={totals.rating?.toFixed(1) ?? "–"}
          icon={Star}
          colour="brick"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("shops.reviews", { count: totals.ratings })}
          </span>
        </Stat>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segments
          label={t("quality.band")}
          items={bandViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item }),
            label: item === "all" ? t("quality.all") : t(`quality.bands.${item}`),
            active: item === view,
            count: item === "all" ? rows.length : rows.filter((row) => row.band === item).length,
            alert: item === "poor",
          }))}
        />
        <span className="ms-auto">
          <FilterPick
            param="sort"
            label={t("shops.sort")}
            options={scoreSorts.map((item) => ({
              value: item,
              label: t(`quality.sorts.${item}`),
            }))}
          />
        </span>
      </div>
      {shown.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Store}
            title={rows.length === 0 ? t("quality.empty") : t("quality.emptyBand")}
            hint={rows.length === 0 ? t("quality.emptyHint") : undefined}
          />
        </div>
      ) : (
        <ListPanel
          label={t("quality.tabs.dukans")}
          columns={columns}
          titles={[
            { label: t("fields.name") },
            { label: t("quality.score") },
            { label: t("quality.kept"), end: true },
            { label: t("quality.inTime"), end: true },
            { label: t("quality.answer"), end: true },
            { label: t("quality.stars"), end: true },
            { label: t("kpi.orders"), end: true },
          ]}
        >
          {shown.map((row) => (
            <Dukan key={row.id} t={t} row={row} locale={locale} />
          ))}
        </ListPanel>
      )}
      <HowItWorks t={t} rule={rule} />
    </>
  );
}

function Dukan({ t, row, locale }: { t: T; row: ScoreRow; locale: string }) {
  const photo = storageUrl(row.photo_path, "shop-media");
  const area = row.area ? localName({ name: row.area, name_ur: row.area_ur }, locale) : null;
  const weakest = weakestPart(row);
  const why = whyOf(t, row);
  const moved = points(t, row.score, row.score_before);
  return (
    <PlainRow columns={columns}>
      <div className="flex min-w-0 items-center gap-3">
        <Avatar className="size-11 rounded-lg">
          {photo ? <AvatarImage src={photo} alt="" /> : null}
          <AvatarFallback name={row.name} />
        </Avatar>
        <div className="min-w-0 flex-1">
          <RowLink href={`/admin/shops/${row.id}`}>
            <span
              dir="auto"
              className="block truncate match-parent text-base font-semibold text-ink"
            >
              {row.name}
            </span>
          </RowLink>
          <span className="block truncate text-sm text-muted">
            {weakest && row.band !== "good" && row.band !== "few"
              ? t(`quality.weak.${weakest}`)
              : (area ?? "–")}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 max-lg:flex-col max-lg:items-end max-lg:gap-1">
        <span className="flex items-center gap-2">
          <bdi className="num font-heading text-xl font-bold text-ink">{row.score ?? "–"}</bdi>
          {moved && moved.way !== "same" ? (
            <span className="lg:hidden">
              <DeltaMark delta={{ ...moved, text: moved.text }} />
            </span>
          ) : null}
        </span>
        <StatusBadge tone={bandTone[row.band]}>{t(`quality.bands.${row.band}`)}</StatusBadge>
      </div>
      <Cell label={t("quality.kept")} value={percent(t, row.kept_share)} />
      <Cell label={t("quality.inTime")} value={percent(t, row.time_share)} />
      <Cell label={t("quality.answer")} value={minutes(t, row.answer_minutes)} />
      <Cell label={t("quality.stars")} value={row.rating?.toFixed(1) ?? "–"} />
      <Cell label={t("kpi.orders")} value={formatNumber(row.orders)} />
      <span className="num col-span-2 text-sm text-muted lg:hidden">
        {[
          t("quality.short", {
            kept: percent(t, row.kept_share),
            time: percent(t, row.time_share),
          }),
          why,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {why ? (
        <span className="num col-span-full hidden text-sm text-muted lg:block lg:ps-14">{why}</span>
      ) : null}
    </PlainRow>
  );
}

const Cell = ({ label, value }: { label: string; value: string }) => (
  <span className="num hidden text-end text-base text-ink lg:block">
    <span className="sr-only">{`${label}: `}</span>
    <bdi>{value}</bdi>
  </span>
);

/** What went wrong, counted: only what there is to say. */
function whyOf(t: T, row: Score & { closings: number }): string {
  return [
    row.missed > 0 ? t("quality.missed", { count: row.missed }) : null,
    row.rejected > 0 ? t("quality.rejected", { count: row.rejected }) : null,
    row.dropped > 0 ? t("quality.dropped", { count: row.dropped }) : null,
    row.closings > 0 ? t("quality.closings", { count: row.closings }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function HowItWorks({ t, rule }: { t: T; rule: ScoreRule }) {
  return (
    <Panel title={t("quality.how.title")} hint={t("quality.how.hint")}>
      <ul className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        {scoreParts.map((part) => (
          <li key={part} className="flex items-start gap-3">
            <span className="num glass-well flex size-11 shrink-0 items-center justify-center rounded-full font-heading text-base font-bold text-ink">
              {scoreWeights[part]}
            </span>
            <span className="min-w-0">
              <span className="block text-base font-semibold text-ink">
                {t(`quality.how.${part}`)}
              </span>
              <span className="num block text-sm text-pretty text-muted">
                {t(`quality.how.${part}Hint`, {
                  answer: rule.answer_minutes,
                  door: rule.door_minutes,
                })}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="num mt-4 border-t border-glass-line pt-3 text-sm text-pretty text-muted">
        {t("quality.how.bands", {
          good: rule.good_score,
          poor: rule.poor_score,
          least: rule.least_orders,
        })}
      </p>
    </Panel>
  );
}
