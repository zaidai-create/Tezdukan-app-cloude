import { getTranslations } from "next-intl/server";
import { weekdays } from "@/features/storefront/hours";
import { hoursToLines, modeOf, readDay, slotsLabel } from "../core/hours";

/** The week as it hangs on the door: one line when every day is the same, else day by day. */
export async function HoursList({ timings }: { timings: unknown }) {
  const [t, days] = await Promise.all([
    getTranslations("admin.form.hours"),
    getTranslations("storefront.hours.days"),
  ]);
  const lines = hoursToLines(timings);
  const mode = modeOf(lines);
  if (mode === "always") return <p className="text-base font-semibold text-ink">{t("always")}</p>;
  if (mode === "same") {
    return (
      <p className="text-base text-ink">
        <span className="text-muted">{t("same")}: </span>
        <bdi className="num font-semibold">{slotsLabel(readDay(lines[0])) || t("closed")}</bdi>
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 sm:grid-cols-2">
      {weekdays.map((day, index) => {
        const words = slotsLabel(readDay(lines[index]));
        return (
          <div key={day} className="flex items-baseline justify-between gap-3">
            <dt className="text-base text-muted">{days(day)}</dt>
            <dd className="num text-end text-base font-semibold text-ink">
              {words ? (
                <bdi>{words}</bdi>
              ) : (
                <span className="font-normal text-muted">{t("closed")}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
