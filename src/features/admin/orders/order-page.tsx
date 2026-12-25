import { cn } from "cn";
import {
  ArrowRight,
  Ban,
  BellRing,
  ClipboardList,
  Clock3,
  History,
  MapPin,
  MessageSquareText,
  ShoppingBag,
  Star,
  Store,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ProductImage } from "@/components/commerce/product-image";
import { StatusBadge } from "@/components/ui/status-badge";
import { storageUrl } from "@/features/ordering/images";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getOrderRider } from "@/features/riders/data";
import { getAdminAccess, hasDesk, mayLookUp } from "../access";
import { RecentChanges } from "../activity/list";
import { idOf } from "../core/params";
import { GiftButton } from "../crm/gift-sheet";
import { mayGive } from "../crm/may-give";
import { RemindButton } from "../live/remind-button";
import { OrderRiderPanel } from "../riders/order-panel";
import type { T } from "../shops/fields";
import { ActionButton } from "../ui/action-button";
import { Ago } from "../ui/ago";
import { ContactLinks } from "../ui/contact";
import { Note } from "../ui/note";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Facts, IconTile, Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { type OrderKind, orderStatusWord, OrderTag } from "../ui/tags";
import { type AdminOrder, getOrder } from "./data";
import { reasonWord } from "./reason";
import { nextStep, stopStep } from "./steps";

type PageParams = Promise<{ kind: string; id: string }>;

/** One order from both sides: what was ordered, who waits for it, and what the team can do. */
export function OrderPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={6} />}>
      <Order params={params} />
    </Suspense>
  );
}

async function Order({ params }: { params: PageParams }) {
  const { kind, id } = await params;
  const access = await getAdminAccess(`/admin/orders/${kind}/${id}`);
  if (!mayLookUp(access)) return <NotYourDesk />;
  if (!idOf(id) || (kind !== "customer" && kind !== "b2b")) notFound();
  const [t, order, rider] = await Promise.all([
    getTranslations("admin"),
    getOrder(kind, id),
    kind === "customer" && hasDesk(access, "orders", "delivery", "support")
      ? getOrderRider(id)
      : null,
  ]);
  if (!order) notFound();
  const mayMove = hasDesk(access, "orders");
  const next = mayMove ? nextStep(kind, order.status) : null;
  const stop = mayMove ? stopStep(kind, order.status) : null;
  const target = { kind, id: order.id };

  return (
    <AdminPage
      back={{ href: "/admin/orders", label: t("orders.title") }}
      lead={
        <IconTile
          icon={kind === "customer" ? ShoppingBag : Truck}
          colour={kind === "customer" ? "green" : "amber"}
          size="lg"
        />
      }
      title={<bdi className="num">{order.number}</bdi>}
      hint={
        <>
          {t(`orders.kindOne.${kind}`)}
          {" · "}
          <Ago value={order.created_at} />
        </>
      }
      tags={
        <>
          <OrderTag kind={kind} status={order.status} />
          {order.stage === "late" ? (
            <StatusBadge tone="danger">{t("orders.late")}</StatusBadge>
          ) : null}
        </>
      }
      actions={
        next || stop ? (
          <>
            {stop ? (
              <ActionButton
                size="md"
                variant="danger-soft"
                change={{ kind: "order", target, patch: { status: stop } }}
                ask={{
                  title: t("orders.stopTitle", { number: order.number }),
                  body: t("orders.stopBody"),
                  confirm: t("orders.stopConfirm"),
                  danger: true,
                }}
                reason
                reasons={[
                  t("orders.reasons.customer"),
                  t("orders.reasons.stock"),
                  t("orders.reasons.answer"),
                  t("orders.reasons.address"),
                ]}
                done={t("orders.stopped")}
              >
                <Ban aria-hidden strokeWidth={1.75} />
                {t("orders.stop")}
              </ActionButton>
            ) : null}
            {next ? (
              <ActionButton
                size="md"
                variant="primary"
                change={{ kind: "order", target, patch: { status: next } }}
                ask={{
                  title: t("orders.moveTitle", { status: await orderStatusWord(kind, next) }),
                  body: t("orders.moveBody"),
                  confirm: t("orders.moveConfirm"),
                }}
                done={t("orders.moved")}
              >
                <ArrowRight aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
                {t("orders.move", { status: await orderStatusWord(kind, next) })}
              </ActionButton>
            ) : null}
          </>
        ) : null
      }
    >
      {order.stage === "late" ? (
        <Late
          t={t}
          clock={order.clock}
          remind={hasDesk(access, "orders", "support") ? order.id : null}
        />
      ) : null}
      {order.reason ? (
        <Note title={t("list.reason", { reason: reasonWord(t, order.reason) })}>
          {order.cancelled_by
            ? t("orders.stoppedBy", {
                name:
                  order.cancelled_by === "buyer"
                    ? order.buyer.name || t("orders.buyer")
                    : order.cancelled_by,
              })
            : null}
        </Note>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Items t={t} order={order} />
          <Timeline t={t} order={order} kind={kind} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Side
            t={t}
            title={t("orders.buyer")}
            icon={kind === "customer" ? UserRound : Store}
            side={order.buyer}
          >
            <p className="num text-base text-muted">
              {t("orders.buyerHistory", {
                orders: order.buyer.orders,
                cancelled: order.buyer.cancelled,
              })}
            </p>
            {kind === "customer" && order.buyer.id && mayGive(access) ? (
              <GiftButton
                person={{ id: order.buyer.id, name: order.buyer.name || t("users.noName") }}
                order={{ id: order.id, number: order.number }}
                className="mt-3"
              />
            ) : null}
          </Side>
          <Address t={t} order={order} />
          {rider ? (
            <OrderRiderPanel
              order={{
                id: order.id,
                number: order.number,
                shop: order.seller.name ?? "",
                status: order.status,
              }}
              info={rider}
              mayGive={hasDesk(access, "delivery", "orders")}
            />
          ) : null}
          <Side
            t={t}
            title={t("orders.seller")}
            icon={kind === "customer" ? Store : Truck}
            side={order.seller}
            lat={order.seller.lat}
            lng={order.seller.lng}
          />
          <Panel icon={Wallet} colour="green" title={t("orders.payment")}>
            <Facts
              empty={t("describe.empty")}
              items={[
                { label: t("orders.payWith"), value: payWord(t, order.payment.method) },
                {
                  label: t("fields.status"),
                  value: t(`orders.payStatus.${order.payment.status}` as "orders.payStatus.paid"),
                },
              ]}
            />
          </Panel>
          {order.review ? (
            <Panel icon={Star} colour="brick" title={t("orders.review")}>
              <p className="num font-heading text-2xl font-bold text-ink">
                {t("orders.stars", { rating: order.review.rating })}
              </p>
              {order.review.comment ? (
                <p className="mt-1 text-base text-ink">
                  <bdi>{order.review.comment}</bdi>
                </p>
              ) : null}
            </Panel>
          ) : null}
        </div>
      </div>
      <RecentChanges entityId={order.id} />
    </AdminPage>
  );
}

/** Which step takes too long, how long it had, and one tap to remind the dukan. */
function Late({
  t,
  clock,
  remind,
}: {
  t: T;
  clock: AdminOrder["clock"];
  /** The order to send a reminder about; null for desks that only look on. */
  remind: string | null;
}) {
  if (!clock) {
    return (
      <Note tone="danger" title={t("orders.lateTitle")}>
        {t("orders.lateB2b")}
      </Note>
    );
  }
  const minutes = Math.round((Date.parse(clock.due) - Date.parse(clock.since)) / 60_000);
  return (
    <Note
      tone="danger"
      icon={Clock3}
      title={t(`orders.lateTitleStep.${clock.step}`)}
      action={remind ? <RemindButton orderId={remind} /> : null}
    >
      {t(`orders.lateBodyStep.${clock.step}`, {
        limit: t("live.minutes", { minutes: formatNumber(minutes) }),
      })}
    </Note>
  );
}

const payWord = (t: T, method: string) =>
  t.has(`orders.pay.${method}` as "orders.pay.cod")
    ? t(`orders.pay.${method}` as "orders.pay.cod")
    : method;

function Items({ t, order }: { t: T; order: AdminOrder }) {
  const { bill } = order;
  const lines = [
    { label: t("orders.subtotal"), value: formatRs(bill.subtotal) },
    ...(bill.discount > 0
      ? [{ label: t("orders.discount"), value: `− ${formatRs(bill.discount)}` }]
      : []),
    {
      label: t("fields.delivery_fee_paisa"),
      value: bill.delivery_fee === 0 ? t("shops.free") : formatRs(bill.delivery_fee),
    },
  ];
  return (
    <Panel
      icon={ClipboardList}
      colour="teal"
      title={t("orders.itemsTitle", { count: order.items.length })}
      flush
    >
      <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        {order.items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-2.5 lg:px-5">
            <span className="size-12 shrink-0 overflow-hidden rounded-md">
              <ProductImage src={storageUrl(item.image_path)} alt={item.name} sizes="48px" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-ink">
                <bdi>{item.name}</bdi>
              </span>
              <span className="num block text-sm text-muted">
                <bdi dir="ltr">
                  {formatNumber(item.qty)} × {formatRs(item.unit_price_paisa)}
                </bdi>
              </span>
            </span>
            <span className="num shrink-0 text-base font-semibold text-ink">
              {formatRs(item.line_total_paisa)}
            </span>
          </li>
        ))}
      </ul>
      {order.changes.length > 0 ? (
        <ul className="flex flex-col gap-1 border-t border-glass-line px-4 py-3 text-sm text-muted lg:px-5">
          {order.changes.map((change, index) => (
            <li key={`${change.at}-${index}`}>
              {change.kind === "removed"
                ? t("orders.itemRemoved", { item: change.item })
                : t("orders.itemReplaced", { item: change.item, other: change.new_item ?? "–" })}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="flex flex-col gap-1.5 border-t border-glass-line px-4 py-3.5 text-base lg:px-5">
        {lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted">{line.label}</dt>
            <dd className="num text-ink">{line.value}</dd>
          </div>
        ))}
        <div className="mt-1 flex items-baseline justify-between gap-4">
          <dt className="font-semibold text-ink">{t("orders.total")}</dt>
          <dd className="num font-heading text-2xl font-bold text-ink">{formatRs(bill.total)}</dd>
        </div>
      </dl>
      {order.notes || order.if_unavailable ? (
        <div className="flex flex-col gap-1 border-t border-glass-line px-4 py-3.5 text-base lg:px-5">
          {order.notes ? (
            <p className="flex items-start gap-2 text-ink">
              <MessageSquareText
                aria-hidden
                className="mt-0.5 size-5 shrink-0 text-muted"
                strokeWidth={1.75}
              />
              <bdi>{order.notes}</bdi>
            </p>
          ) : null}
          {order.if_unavailable ? (
            <p className="text-sm text-muted">
              {t("orders.ifMissing")}{" "}
              {t(`orders.missing.${order.if_unavailable}` as "orders.missing.call_me")}
            </p>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

async function Timeline({ t, order, kind }: { t: T; order: AdminOrder; kind: OrderKind }) {
  const moved = await Promise.all(
    order.timeline.map(async (step) => ({
      key: step.status,
      at: step.at,
      by: step.by,
      note: step.note,
      word: await orderStatusWord(kind, step.status),
      icon: null,
    })),
  );
  // What the clock did in between: reminders to the dukan, and the moment a step became late.
  const alerts = order.alerts.flatMap((alert) => [
    ...(alert.reminded_at
      ? [
          {
            key: `${alert.step}-reminded`,
            at: alert.reminded_at,
            by: null,
            note: null,
            word: t("orders.alerts.reminded", { count: alert.reminders }),
            icon: BellRing,
          },
        ]
      : []),
    ...(alert.late_at
      ? [
          {
            key: `${alert.step}-late`,
            at: alert.late_at,
            by: null,
            note: null,
            word: t(`orders.alerts.late.${alert.step}`),
            icon: Clock3,
          },
        ]
      : []),
  ]);
  const steps = [...moved, ...alerts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const last = moved.at(-1)?.key;
  return (
    <Panel icon={History} colour="ocean" title={t("orders.timeline")}>
      <ol className="flex flex-col">
        {steps.map((step, index) => (
          <li key={`${step.key}-${step.at}`} className="relative flex gap-3.5 pb-5 last:pb-0">
            {index < steps.length - 1 ? (
              <span
                aria-hidden
                className="absolute start-[5px] top-4 bottom-0 w-0.5 bg-glass-line"
              />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "mt-1.5 size-3 shrink-0 rounded-full",
                step.icon ? "bg-awning" : step.key === last ? "bg-primary" : "bg-border-strong",
              )}
            />
            <span className="min-w-0">
              <span
                className={cn(
                  "flex items-center gap-1.5 text-base",
                  step.icon ? "text-muted" : "font-semibold text-ink",
                )}
              >
                {step.icon ? (
                  <step.icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                ) : null}
                {step.word}
              </span>
              <span className="num block text-sm text-muted">
                <bdi dir="ltr">{formatDateTime(step.at)}</bdi>
                {step.by ? (
                  <>
                    {" · "}
                    <bdi>{step.by}</bdi>
                  </>
                ) : null}
              </span>
              {step.note ? (
                <span className="block text-sm text-ink">
                  <bdi>{step.note}</bdi>
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

const sidePath = { shop: "shops", org: "distributors", person: "users" } as const;

function Side({
  t,
  title,
  icon,
  side,
  lat,
  lng,
  children,
}: {
  t: T;
  title: string;
  icon: typeof Store;
  side: Pick<AdminOrder["buyer"], "kind" | "id" | "name" | "phone">;
  lat?: number | null;
  lng?: number | null;
  children?: ReactNode;
}) {
  const name = <bdi>{side.name || t("users.noName")}</bdi>;
  return (
    <Panel icon={icon} colour={side.kind === "org" ? "amber" : "ocean"} title={title}>
      <div className="flex flex-col gap-3">
        <div>
          <p className="text-lg font-semibold text-ink">
            {side.id ? (
              <Link
                href={`/admin/${sidePath[side.kind]}/${side.id}`}
                className="text-primary-strong hover:underline"
              >
                {name}
              </Link>
            ) : (
              name
            )}
          </p>
          {side.phone ? (
            <p className="text-base text-muted">
              <PhoneText phone={side.phone} />
            </p>
          ) : null}
          {children}
        </div>
        <ContactLinks phone={side.phone} lat={lat} lng={lng} />
      </div>
    </Panel>
  );
}

function Address({ t, order }: { t: T; order: AdminOrder }) {
  const { address } = order;
  if (!address) return null;
  const lines = [address.text, address.line1, address.line2, address.landmark, address.city].filter(
    Boolean,
  );
  return (
    <Panel icon={MapPin} colour="brick" title={t("orders.address")}>
      <div className="flex flex-col gap-3">
        <p className="text-base text-ink">
          {address.label ? <bdi className="block font-semibold">{address.label}</bdi> : null}
          <bdi>{lines.join(", ") || "–"}</bdi>
        </p>
        <ContactLinks phone={null} lat={address.lat ?? null} lng={address.lng ?? null} />
      </div>
    </Panel>
  );
}
