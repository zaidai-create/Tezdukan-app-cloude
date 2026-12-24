import { Gift } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { Link } from "@/i18n/navigation";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { couponGives } from "./coupons";
import type { AdminCoupon } from "./data";
import type { T } from "./fields";
import { Period, StateTag } from "./state-tag";

const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_104px_120px_minmax(0,1.2fr)_64px]";

/** Coupons that work for chosen people alone: a sorry, a thank-you, or a message to a group. */
export function GivenCoupons({
  t,
  coupons,
  mayOpen,
}: {
  t: T;
  coupons: AdminCoupon[];
  /** This desk may open the page of a person. */
  mayOpen: boolean;
}) {
  if (coupons.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere icon={Gift} title={t("promotions.noGiven")} />
      </div>
    );
  }
  return (
    <ListPanel
      label={t("promotions.given")}
      columns={columns}
      titles={[
        { label: t("fields.code") },
        { label: t("promotions.whoFor") },
        { label: t("promotions.used"), end: true },
        { label: t("promotions.cost"), end: true },
        { label: t("fields.status") },
        { label: "" },
      ]}
    >
      {coupons.map((coupon) => {
        const people = coupon.people ?? 0;
        const used =
          people > 1
            ? t("promotions.usedOf", {
                used: formatNumber(coupon.uses),
                limit: formatNumber(people),
              })
            : formatNumber(coupon.uses);
        return (
          <PlainRow key={coupon.id} columns={columns}>
            <div className="min-w-0">
              <span
                dir="ltr"
                className="num inline-block max-w-full truncate rounded-md border border-dashed border-primary bg-primary-soft px-2 text-base font-bold text-primary-strong"
              >
                {coupon.code}
              </span>
              <p className="text-sm text-muted">{couponGives(t, coupon)}</p>
            </div>
            <div className="order-last col-span-full min-w-0 lg:order-none lg:col-span-1">
              <p dir="auto" className="truncate match-parent text-base font-semibold text-ink">
                {coupon.person && mayOpen ? (
                  <Link
                    href={`/admin/users/${coupon.person.id}`}
                    className="text-primary-strong hover:underline"
                  >
                    {coupon.person.name}
                  </Link>
                ) : (
                  (coupon.person?.name ?? t("crm.groups.count", { count: people }))
                )}
              </p>
              <p className="text-sm text-muted">
                {coupon.made_for ? t(`promotions.madeFor.${coupon.made_for}`) : null}
                <span className="num lg:hidden">
                  {" · "}
                  {t("promotions.usedCost", { used, cost: formatRs(coupon.given_paisa) })}
                </span>
              </p>
            </div>
            <span className="num hidden text-end text-base text-ink lg:block">{used}</span>
            <span className="num hidden text-end text-base font-semibold text-ink lg:block">
              {formatRs(coupon.given_paisa)}
            </span>
            <span className="order-last col-span-full flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted lg:order-none lg:col-span-1">
              <StateTag t={t} state={coupon.state} />
              <span>
                <Period t={t} row={coupon} />
              </span>
            </span>
            <span className="flex items-center justify-end">
              <LiveSwitch
                label={t("promotions.turnOn", { name: coupon.code })}
                checked={coupon.is_active}
                kind="entity"
                target={{ entity: "coupon", id: coupon.id }}
                field="is_active"
              />
            </span>
          </PlainRow>
        );
      })}
    </ListPanel>
  );
}
