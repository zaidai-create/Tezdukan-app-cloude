import { UserRoundX } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import { Ago } from "../ui/ago";
import { ContactLinks } from "../ui/contact";
import { NothingHere } from "../ui/list";
import { PhoneText } from "../ui/phone-text";
import { type Deletion, getDeletions } from "./data";
import { DeletionButtons, FinishButton } from "./leaving-buttons";

const tone: Record<Deletion["status"], StatusTone> = {
  requested: "warning",
  in_review: "warning",
  completed: "success",
  rejected: "neutral",
};

/** People who asked for their account to be deleted, and what has to be settled first. */
export async function Leaving({ mayDecide }: { mayDecide: boolean }) {
  const [t, rows] = await Promise.all([
    getTranslations("admin"),
    mayDecide ? getDeletions() : ([] as Deletion[]),
  ]);
  const open = rows.filter((row) => row.status === "requested" || row.status === "in_review");
  const past = rows.filter((row) => !open.includes(row));
  return (
    <>
      {open.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={UserRoundX}
            title={t("users.leaving.empty")}
            hint={t("users.leaving.emptyHint")}
          />
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {open.map((row) => {
            const blockers = [
              row.on_team ? t("users.leaving.onTeam") : null,
              row.open_orders > 0
                ? t("users.leaving.openOrders", { count: row.open_orders })
                : null,
              row.owns.length > 0 ? t("users.leaving.owns", { names: row.owns.join(", ") }) : null,
            ].filter((line) => line !== null);
            return (
              <li
                key={row.id}
                className="glass-panel flex min-w-0 flex-col gap-4 rounded-xl p-4 lg:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-heading text-xl font-semibold text-ink">
                      {row.user_id ? (
                        <Link href={`/admin/users/${row.user_id}`} className="hover:underline">
                          <bdi>{row.full_name || t("users.noName")}</bdi>
                        </Link>
                      ) : (
                        <bdi>{row.full_name || t("users.noName")}</bdi>
                      )}
                    </h3>
                    <p className="text-base text-muted">
                      {row.phone ? <PhoneText phone={row.phone} /> : null}
                    </p>
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge tone={tone[row.status]}>
                      {t(`users.leaving.status.${row.status}`)}
                    </StatusBadge>
                    <Ago value={row.created_at} className="text-sm text-muted" />
                  </span>
                </div>
                <p className="text-base text-ink">
                  {row.reason ? (
                    <bdi>{t("list.reason", { reason: row.reason })}</bdi>
                  ) : (
                    <span className="text-muted">{t("users.leaving.noReason")}</span>
                  )}
                </p>
                <ContactLinks phone={row.phone} />
                {blockers.length > 0 ? (
                  <ul className="flex flex-col gap-1 rounded-lg bg-awning-soft px-4 py-3 text-base text-awning-ink">
                    {blockers.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-auto border-t border-glass-line pt-4">
                  <DeletionButtons
                    id={row.id}
                    name={row.full_name || t("users.noName")}
                    reviewing={row.status === "in_review"}
                    held={blockers.length > 0}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {past.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="px-1 font-heading text-xl font-semibold text-ink">
            {t("users.leaving.past")}
          </h2>
          <ul className="glass-panel flex flex-col divide-y divide-glass-line overflow-hidden rounded-xl">
            {past.map((row) => (
              <li
                key={row.id}
                className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-5"
              >
                <StatusBadge tone={tone[row.status]}>
                  {t(`users.leaving.status.${row.status}`)}
                </StatusBadge>
                <span className="min-w-0 flex-1 text-base text-ink">
                  {row.status === "completed" ? (
                    t("users.leaving.gone")
                  ) : (
                    <bdi>{row.full_name || t("users.noName")}</bdi>
                  )}
                  {row.notes ? <bdi className="block text-sm text-muted">{row.notes}</bdi> : null}
                </span>
                <span className="num text-sm text-muted">
                  {row.handled_at ? formatDate(row.handled_at) : null}
                  {row.handled_by ? (
                    <>
                      {" · "}
                      <bdi>{row.handled_by}</bdi>
                    </>
                  ) : null}
                </span>
                {row.status === "completed" && row.user_id ? <FinishButton id={row.id} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
