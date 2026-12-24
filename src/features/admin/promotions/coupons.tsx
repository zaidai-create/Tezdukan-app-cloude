import { BellPlus, Pencil, Plus, TicketPercent } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import type { Option } from "../core/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import type { AdminCoupon } from "./data";
import { couponFields, type T } from "./fields";
import { Period, StateTag } from "./state-tag";

const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1.6fr)_104px_120px_minmax(0,1.2fr)_152px]";

/** What the discount is, in one short line. */
export function couponGives(t: T, coupon: AdminCoupon): string {
  switch (coupon.kind) {
    case "percent":
      return coupon.max_discount_paisa
        ? t("promotions.give.percentMax", {
            percent: String(coupon.percent ?? 0),
            max: formatRs(coupon.max_discount_paisa),
          })
        : t("promotions.give.percent", { percent: String(coupon.percent ?? 0) });
    case "amount":
      return t("promotions.give.amount", { amount: formatRs(coupon.amount_paisa ?? 0) });
    case "free_delivery":
      return t("promotions.give.free_delivery");
  }
}

function couponRules(t: T, coupon: AdminCoupon): string {
  return [
    coupon.min_order_paisa > 0
      ? t("promotions.rule.min", { amount: formatRs(coupon.min_order_paisa) })
      : null,
    coupon.first_order_only ? t("promotions.rule.first") : null,
    coupon.per_person_limit === 1
      ? t("promotions.rule.once")
      : t("promotions.rule.times", { count: String(coupon.per_person_limit) }),
    coupon.shops.length === 1
      ? coupon.shops[0]?.name
      : coupon.shops.length > 1
        ? t("promotions.rule.dukans", { count: coupon.shops.length })
        : null,
    coupon.area_ids.length > 0
      ? t("promotions.rule.areas", { count: coupon.area_ids.length })
      : null,
    coupon.paid_by === "dukan" ? t("promotions.rule.dukanPays") : null,
    coupon.is_listed ? null : t("promotions.rule.unlisted"),
  ]
    .filter(Boolean)
    .join(" · ");
}

const newCoupon = {
  kind: "percent",
  per_person_limit: 1,
  paid_by: "platform",
  is_listed: true,
  first_order_only: false,
};

export function AddCoupon({ t, dukans, areas }: { t: T; dukans: Option[]; areas: Option[] }) {
  return (
    <EditSheet
      entity="coupon"
      id={null}
      title={t("promotions.addCoupon")}
      groups={couponFields(t, { dukans, areas, isNew: true })}
      values={newCoupon}
      variant="primary"
      size="md"
    >
      <Plus aria-hidden strokeWidth={1.75} />
      {t("promotions.addCoupon")}
    </EditSheet>
  );
}

/** Codes people type in the cart: what each gives, who may use it, what it has cost. */
export function CouponsTab({
  t,
  coupons,
  dukans,
  areas,
  mayTell,
}: {
  t: T;
  coupons: AdminCoupon[];
  dukans: Option[];
  areas: Option[];
  /** This desk may also send notifications. */
  mayTell: boolean;
}) {
  if (coupons.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={TicketPercent}
          title={t("promotions.noCoupons")}
          hint={t("promotions.noCouponsHint")}
          action={<AddCoupon t={t} dukans={dukans} areas={areas} />}
        />
      </div>
    );
  }
  const groups = couponFields(t, { dukans, areas, isNew: false });
  return (
    <ListPanel
      label={t("promotions.tabs.coupons")}
      columns={columns}
      titles={[
        { label: t("fields.code") },
        { label: t("promotions.gives") },
        { label: t("promotions.used"), end: true },
        { label: t("promotions.cost"), end: true },
        { label: t("fields.status") },
        { label: "" },
      ]}
    >
      {coupons.map((coupon) => {
        const gives = couponGives(t, coupon);
        const used =
          coupon.total_limit === null
            ? formatNumber(coupon.uses)
            : t("promotions.usedOf", {
                used: formatNumber(coupon.uses),
                limit: formatNumber(coupon.total_limit),
              });
        const tell = new URLSearchParams({
          to: "customers",
          title: coupon.title,
          body: t("promotions.tellBody", { gives, code: coupon.code }),
          link: "/",
        });
        return (
          <PlainRow key={coupon.id} columns={columns}>
            <div className="min-w-0">
              <span
                dir="ltr"
                className="num inline-block max-w-full truncate rounded-md border border-dashed border-primary bg-primary-soft px-2 text-base font-bold text-primary-strong"
              >
                {coupon.code}
              </span>
              <p dir="auto" className="truncate match-parent text-sm text-muted">
                {coupon.title}
              </p>
            </div>
            <div className="order-last col-span-full min-w-0 lg:order-none lg:col-span-1">
              <p className="text-base font-semibold text-ink">{gives}</p>
              <p className="text-sm text-pretty text-muted">{couponRules(t, coupon)}</p>
              <p className="num text-sm text-muted lg:hidden">
                {t("promotions.usedCost", { used, cost: formatRs(coupon.given_paisa) })}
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
              {mayTell && coupon.state === "on" ? (
                <Button asChild variant="ghost" size="icon">
                  <Link href={`/admin/broadcast?${tell}`}>
                    <BellPlus aria-hidden strokeWidth={1.75} />
                    <span className="sr-only">{t("promotions.tell", { code: coupon.code })}</span>
                  </Link>
                </Button>
              ) : null}
              <EditSheet
                entity="coupon"
                id={coupon.id}
                title={coupon.code}
                groups={groups}
                values={coupon}
                variant="ghost"
                size="icon"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.edit", { name: coupon.code })}</span>
              </EditSheet>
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
