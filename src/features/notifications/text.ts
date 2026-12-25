import type { useTranslations } from "next-intl";
import { formatDate } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { riderReasonOf } from "@/features/riders/schemas";
import type { AppNotification } from "./schemas";

type NotificationsT = ReturnType<typeof useTranslations<"notifications">>;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" ? value : Number(value) || 0);

/** What is left in a dukan's book with TezDukan after a payment. */
function duesBalance(t: NotificationsT, balance: number): string {
  const amount = formatRs(Math.abs(balance));
  if (balance > 0) return t("events.duesYouOwe", { amount });
  return balance < 0 ? t("events.duesWeOwe", { amount }) : t("events.duesClear");
}

const steps = ["accept", "pack", "road"] as const;
const stepOf = (d: AppNotification["data"]) => steps.find((item) => item === d.step) ?? "accept";
const stepKeys = {
  accept: { title: "remindAccept", body: "remindAcceptBody", late: "orderLateAccept" },
  pack: { title: "remindPack", body: "remindPackBody", late: "orderLatePack" },
  road: { title: "remindRoad", body: "remindRoadBody", late: "orderLateRoad" },
} as const;

/** Coupons the panel sends by itself, and the sentence each comes with. */
const couponWords = {
  "coupon.welcome": "events.couponWelcomeBody",
  "coupon.back": "events.couponBackBody",
  "coupon.thanks": "events.couponThanksBody",
} as const;
type RuleCoupon = keyof typeof couponWords;

/** A rider's reason is a word of the app, not a sentence somebody typed. */
const riderReason = (t: NotificationsT, d: AppNotification["data"]): string | null => {
  const reason = riderReasonOf(str(d.reason));
  return reason ? t(`events.riderReasons.${reason}`) : str(d.reason) || null;
};

const taskRules = ["dukan_new", "dukan_quiet", "dukan_missed", "review_bad"] as const;

/** What a follow-up asks for: a person's own words, or those of the rule that made it. */
function taskWords(t: NotificationsT, d: AppNotification["data"]): string {
  const rule = taskRules.find((item) => item === d.rule);
  if (!rule) return str(d.title);
  const facts = (d.facts ?? {}) as Record<string, unknown>;
  return t(`events.taskRules.${rule}`, {
    days: num(facts.days),
    orders: num(facts.orders),
    stars: num(facts.stars),
  });
}

/**
 * Notifications are written by the database in English, with the event and its facts in
 * `data`. Known events are shown in the reader's language from those facts; anything else
 * falls back to the stored text. Used for the in-app list and for push (server side).
 */
export function notificationText(
  t: NotificationsT,
  n: Pick<AppNotification, "title" | "body" | "data">,
): { title: string; body: string | null } {
  const d = n.data;
  const number = str(d.order_number);
  switch (d.event) {
    case "order.created":
      return { title: t("events.orderCreated", { number }), body: n.body };
    case "order.cancelled":
      return { title: t("events.orderCancelled", { number }), body: n.body };
    case "order.confirmed":
      return {
        title: t("events.orderConfirmed", { number }),
        body: str(d.org_name) ? t("events.orderConfirmedBody", { org: str(d.org_name) }) : n.body,
      };
    case "order.dispatched":
      return {
        title: t("events.orderDispatched", { number }),
        body: t("events.orderDispatchedBody"),
      };
    case "order.delivered":
      return {
        title: t("events.orderDelivered", { number }),
        body: t("events.orderDeliveredBody", {
          invoice: str(d.invoice_number),
          total: formatRs(num(d.total_paisa)),
        }),
      };
    case "order.confirmation_requested":
      return {
        title: t("events.confirmRequested", { number }),
        body: t("events.confirmRequestedBody", {
          org: str(d.org_name),
          total: formatRs(num(d.total_paisa)),
        }),
      };
    case "order.shop_confirmed":
      return {
        title: t("events.shopConfirmed", { shop: str(d.shop_name), number }),
        body: t("events.shopConfirmedBody"),
      };
    case "customer_order.placed":
      return {
        title: t("events.customerOrderPlaced", { number }),
        body: t("events.customerOrderPlacedBody", {
          name: str(d.customer_name),
          total: formatRs(num(d.total_paisa)),
        }),
      };
    case "customer_order.accepted":
      return { title: t("events.customerOrderAccepted", { shop: str(d.shop_name) }), body: number };
    case "customer_order.packed":
      return { title: t("events.customerOrderPacked", { number }), body: str(d.shop_name) };
    case "customer_order.out_for_delivery":
      return { title: t("events.customerOrderOnTheWay", { number }), body: str(d.shop_name) };
    case "customer_order.delivered":
      return { title: t("events.customerOrderDelivered", { number }), body: str(d.shop_name) };
    case "customer_order.rejected":
      return {
        title: t("events.customerOrderRejected", { shop: str(d.shop_name) }),
        body: str(d.reason) || number,
      };
    case "customer_order.cancelled":
      return { title: t("events.customerOrderCancelled", { number }), body: str(d.shop_name) };
    case "customer_order.cancelled_by_customer":
      return {
        title: t("events.customerOrderCancelledByCustomer", { name: str(d.customer_name), number }),
        body: null,
      };
    case "customer_order.remind": {
      const keys = stepKeys[stepOf(d)];
      return {
        title: t(`events.${keys.title}`, { number }),
        body: t(`events.${keys.body}`, { minutes: String(num(d.minutes)) }),
      };
    }
    case "customer_order.no_answer":
      return {
        title: t("events.noAnswer", { shop: str(d.shop_name) }),
        body: t("events.noAnswerBody", { number }),
      };
    case "customer_order.missed":
      return {
        title: t("events.missedOrder", { number }),
        body: t("events.missedOrderBody", { minutes: String(num(d.minutes)) }),
      };
    case "shop.closed_by_itself":
      return {
        title: t("events.closedByItself"),
        body: t("events.closedByItselfBody", { orders: String(num(d.orders)) }),
      };
    case "order.late":
      return {
        title: t("events.orderLate", { number }),
        body: t(`events.${stepKeys[stepOf(d)].late}`, {
          shop: str(d.shop_name),
          minutes: String(num(d.minutes)),
        }),
      };
    case "orders.late":
      return {
        title: t("events.ordersLate", { count: String(num(d.count)) }),
        body: t("events.ordersLateBody"),
      };
    case "shop.missed_orders":
      return {
        title: t("events.shopMissed", { shop: str(d.shop_name) }),
        body: t("events.shopMissedBody", { orders: String(num(d.orders)) }),
      };
    case "customer_order.moved_by_team":
    case "order.moved_by_team":
      return { title: t("events.movedByTeam", { number }), body: n.body };
    case "rider.welcome":
      return { title: t("events.riderWelcome"), body: t("events.riderWelcomeBody") };
    case "rider.job":
      return {
        title: t("events.riderJob"),
        body: t("events.riderJobBody", { shop: str(d.shop_name), number }),
      };
    case "rider.gone":
      return { title: t("events.riderGone"), body: null };
    case "rider.off":
      return { title: t("events.riderOff", { number }), body: str(d.shop_name) || null };
    case "rider.take_back":
      return { title: t("events.riderTakeBack", { number }), body: str(d.shop_name) || null };
    case "rider.needed":
      return { title: t("events.riderNeeded"), body: `${str(d.shop_name)}, ${number}` };
    case "rider.coming":
      return { title: t("events.riderComing", { name: str(d.name), number }), body: null };
    case "rider.delivered":
      return { title: t("events.riderDelivered", { name: str(d.name), number }), body: null };
    case "rider.none":
      return { title: t("events.riderNone", { number }), body: t("events.riderNoneBody") };
    case "rider.problem":
      return {
        title: t("events.riderProblem", { name: str(d.name), number }),
        body: riderReason(t, d),
      };
    case "rider.gave_back":
      return {
        title: t("events.riderGaveBack", { name: str(d.name), number }),
        body: riderReason(t, d),
      };
    case "rider.handed":
      return {
        title: t("events.riderHanded", { amount: formatRs(num(d.amount_paisa)) }),
        body: null,
      };
    case "rider.paid":
      return {
        title: t("events.riderPaid", { amount: formatRs(num(d.amount_paisa)) }),
        body: null,
      };
    case "rider.cash_fix":
    case "rider.pay_fix":
      return {
        title: t("events.riderFixed", { amount: formatRs(num(d.amount_paisa)) }),
        body: null,
      };
    case "area.paused":
      return { title: t("events.areaPaused", { area: str(d.area) }), body: str(d.reason) || null };
    case "area.resumed":
      return { title: t("events.areaResumed", { area: str(d.area) }), body: null };
    case "shop.terms_changed":
      return { title: t("events.termsChanged"), body: t("events.termsChangedBody") };
    case "shop.product_changed":
      return {
        title: t("events.productChanged", { product: str(d.product) }),
        body: t("events.productChangedBody"),
      };
    case "shop.shelf_filled":
      return {
        title: t("events.shelfFilled"),
        body: t("events.shelfFilledBody", { count: num(d.count) }),
      };
    // The body is the name, or the reason the team wrote.
    case "shop.approved":
      return { title: t("events.shopApproved"), body: n.body };
    case "shop.rejected":
      return { title: t("events.shopRejected"), body: n.body };
    case "shop.suspended":
      return { title: t("events.shopPaused"), body: n.body };
    case "organization.approved":
      return { title: t("events.orgApproved"), body: n.body };
    case "organization.rejected":
      return { title: t("events.orgRejected"), body: n.body };
    case "organization.suspended":
      return { title: t("events.orgPaused"), body: n.body };
    case "dues.payment":
      return {
        title: t("events.duesPayment", { amount: formatRs(num(d.amount_paisa)) }),
        body: duesBalance(t, num(d.balance_paisa)),
      };
    case "dues.payout":
      return {
        title: t("events.duesPayout", { amount: formatRs(num(d.amount_paisa)) }),
        body: duesBalance(t, num(d.balance_paisa)),
      };
    case "dues.adjustment":
      return { title: t("events.duesAdjusted"), body: duesBalance(t, num(d.balance_paisa)) };
    case "dues.reminder":
      return {
        title: t("events.duesReminder", { amount: formatRs(num(d.balance_paisa)) }),
        body: t("events.duesReminderBody"),
      };
    case "dues.voided":
      return {
        title: t("events.duesVoided", { amount: formatRs(num(d.amount_paisa)) }),
        body: duesBalance(t, num(d.balance_paisa)),
      };
    case "account.password":
      return { title: t("events.passwordGiven"), body: t("events.passwordGivenBody") };
    // The lock of the control panel: what an owner hears, and what the person it is about hears.
    case "security.pin_set":
      return { title: t("events.pinSet", { name: str(d.name) }), body: null };
    case "security.pin_set_mine":
      return { title: t("events.pinSetMine"), body: t("events.notYou") };
    case "security.too_many":
      return { title: t("events.panelTries", { name: str(d.name) }), body: null };
    case "security.too_many_mine":
      return { title: t("events.panelTriesMine"), body: t("events.notYou") };
    case "security.device_new":
      return { title: t("events.panelDevice", { name: str(d.name) }), body: null };
    case "security.device_new_mine":
      return { title: t("events.panelDeviceMine"), body: t("events.notYou") };
    case "security.device_waiting":
      return { title: t("events.panelWaiting", { name: str(d.name) }), body: null };
    case "security.device_approved_mine":
      return { title: t("events.panelApproved"), body: null };
    case "security.pin_reset_mine":
      return { title: t("events.pinCleared"), body: t("events.pinClearedBody") };
    case "team.added":
      return { title: t("events.teamAdded"), body: t("events.teamAddedBody") };
    case "crm.assigned":
      return {
        title: t("events.crmAssigned", { name: str(d.name) }),
        body: t("events.crmAssignedBody"),
      };
    case "crm.assigned_many":
      return {
        title: t("events.crmAssignedMany", { count: num(d.count) }),
        body: t("events.crmAssignedManyBody", { file: str(d.file) }),
      };
    case "crm.due":
      return { title: t("events.crmDue", { title: taskWords(t, d) }), body: str(d.name) || null };
    case "support.team_requested":
      return {
        title: str(d.name) ? t("events.supportAsked", { name: str(d.name) }) : n.title,
        // Their last words, unless they said nothing yet.
        body: n.body && n.body !== "Support chat" ? n.body : t("events.supportAskedBody"),
      };
    case "support.assigned":
      return {
        title: t("events.supportAssigned", { name: str(d.name) }),
        // What the colleague wrote for them says more than who sent it.
        body: str(d.note) || (str(d.by) ? t("events.supportAssignedBy", { by: str(d.by) }) : null),
      };
    case "support.freed":
      return {
        title: t("events.supportFreed", { count: num(d.count) }),
        body: str(d.name) ? t("events.supportFreedBody", { name: str(d.name) }) : null,
      };
    case "support.late":
      return {
        title: t("events.supportLate", { name: str(d.name) }),
        body: t("events.supportLateBody", { minutes: num(d.minutes) }),
      };
    case "support.very_late":
      return {
        title: t("events.supportVeryLate", { name: str(d.name) }),
        body: t("events.supportVeryLateBody", { minutes: num(d.minutes) }),
      };
    case "support.finished":
      return { title: t("events.supportFinished"), body: t("events.supportFinishedBody") };
    case "coupon.sorry":
    case "coupon.welcome":
    case "coupon.back":
    case "coupon.thanks": {
      const end = Date.parse(str(d.ends_at));
      if (Number.isNaN(end)) return { title: n.title, body: n.body };
      return {
        title: t("events.couponSorry", { amount: formatRs(num(d.amount_paisa)) }),
        // The end is the first moment it no longer works.
        body: t(
          d.event === "coupon.sorry"
            ? "events.couponSorryBody"
            : couponWords[d.event as RuleCoupon],
          { code: str(d.code), date: formatDate(new Date(end - 1)) },
        ),
      };
    }
    case "schedule.failed":
      return { title: t("events.scheduleFailed"), body: n.body };
    default:
      return { title: n.title, body: n.body };
  }
}
