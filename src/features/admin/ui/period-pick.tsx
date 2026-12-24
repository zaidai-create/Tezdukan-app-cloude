import type { getTranslations } from "next-intl/server";
import { hrefWith, type Params } from "../core/params";
import { type Period, periodKeys, periodQuery } from "../core/period";
import { OwnDates } from "./own-dates";
import { Segments } from "./segments";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** This month, last month, the last days, or any dates: kept in the address like a filter. */
export function PeriodPick({
  t,
  path,
  params,
  period,
  today,
}: {
  t: T;
  path: string;
  params: Params;
  period: Period;
  today: string;
}) {
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2 print:hidden">
      <Segments
        label={t("ranges.label")}
        items={periodKeys.map((key) => ({
          href: hrefWith(path, params, { ...periodQuery({ ...period, key }), page: null }),
          label: t(`period.${key}`),
          active: period.key === key,
        }))}
      />
      <OwnDates
        key={`${period.from}-${period.to}`}
        from={period.from}
        to={period.to}
        chosen={period.key === null}
        today={today}
      />
    </div>
  );
}
