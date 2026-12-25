import "server-only";
import { defaultLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { getActivity } from "../activity/data";
import { titleOf } from "../activity/name";
import { getPlanned } from "../activity/schedule";
import { getRuleResults } from "../automatic/data";
import { getBroadcasts } from "../broadcast/data";
import { getProduct, getProducts, getShelves, productViews } from "../catalog/data";
import { areaOptions, getAreas } from "../core/areas";
import { getDescriber, panelWords } from "../core/describe";
import { oneOf } from "../core/params";
import type { Period } from "../core/period";
import { read } from "../core/rpc";
import {
  getAbout,
  getFollowups,
  getGroupPeople,
  getGroups,
  getLead,
  getLeads,
  getResults,
} from "../crm/data";
import { customerGroups, followupViews, leadStages } from "../crm/schemas";
import type { Desk } from "../desks";
import { getLive } from "../live/data";
import { getMoney } from "../money/data";
import { getOrder, getOrders, orderViews } from "../orders/data";
import { nextStep, stopStep } from "../orders/steps";
import { getOrg, getOrgShelf, getOrgs, orgShelfViews, orgViews } from "../orgs/data";
import { overviewSchema } from "../overview/schemas";
import { getPeople, getPerson, peopleViews } from "../people/data";
import { getCoupons, getPromotions } from "../promotions/data";
import { getScorecard, getScorecards, getRisky, sorted } from "../quality/data";
import { getCustomerReport, getReport } from "../reports/data";
import { getReviews, reviewViews } from "../reviews/data";
import { getRider, getRiders } from "../riders/data";
import { getAdminBadges } from "../shell/data";
import { foundSchema } from "../shell/schemas";
import { getShelf, getShop, getShops, shelfViews, shopSorts, shopViews } from "../shops/data";
import { chatViews } from "../support/schemas";
import { getCareTeam, getChats, getHelpDesk } from "../support/data";
import type { OrderKind } from "../ui/tags";
import { changeable, describeColumn, fromColumn, nameOf } from "./columns";
import type { RefKind, Veil } from "./veil";

/**
 * What Tez reads, through the same functions as the pages, so a desk sees here what it sees
 * there. Each answer is written out field by field: something new in the database stays in the
 * panel until somebody adds it here. No names of people, numbers, addresses, places on the map,
 * chats, comments or notes: those are looked at in the panel.
 */
export const ROWS = 15;

const rs = (paisa: number | null | undefined) => (typeof paisa === "number" ? paisa / 100 : null);
const at = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : null);
/** A reason picked from a list is a word; one written by hand may name somebody. */
const known = (reason: string | null) =>
  reason === null ? null : /^[a-z_]+$/.test(reason) ? reason : "written by hand, see the panel";

/** An order is found by its kind and its id. */
export const orderId = (kind: OrderKind, id: string) => `${kind}:${id}`;
export function orderOf(id: string): { kind: OrderKind; id: string } {
  const [kind = "", uuid = ""] = id.split(":");
  return { kind: kind === "b2b" ? "b2b" : "customer", id: uuid };
}

/** The boxes of a record that Tez can change, and what is in them now. */
function boxes(kind: RefKind, now: Record<string, unknown>, veil: Veil) {
  const columns = (changeable[kind] ?? []).filter((column) => !column.adding);
  const values: Record<string, unknown> = {};
  for (const column of columns) {
    // Written by hand, or about a person: seen in the panel only.
    if (["note", "plate"].includes(column.column)) continue;
    const kept = now[column.column];
    const value =
      column.kind === "phone"
        ? veil.phone(typeof kept === "string" ? kept : null)
        : fromColumn(column, kept);
    if (value !== undefined && value !== null) values[nameOf(column)] = value;
  }
  return { now: values, can_change: columns.map(describeColumn) };
}

// Lists -------------------------------------------------------------------------------------

export const listNames = [
  "customer_orders",
  "stock_orders",
  "shops",
  "distributors",
  "people",
  "products",
  "shelf",
  "categories",
  "brands",
  "areas",
  "coupons",
  "banners",
  "deals",
  "reviews",
  "leads",
  "followups",
  "customer_groups",
  "group_people",
  "risky_customers",
  "scores",
  "riders",
  "chats",
  "help_answers",
  "messages_sent",
  "planned",
  "activity",
] as const;
export type ListName = (typeof listNames)[number];

/** The views of a list, for the tool's description. */
export const listViews: Partial<Record<ListName, readonly string[]>> = {
  customer_orders: orderViews,
  stock_orders: orderViews,
  shops: shopViews,
  distributors: orgViews,
  people: peopleViews,
  products: productViews,
  shelf: shelfViews,
  reviews: reviewViews,
  leads: ["all", ...leadStages],
  followups: followupViews,
  group_people: customerGroups,
  chats: chatViews,
};

export type ListAsk = {
  what: ListName;
  view?: string;
  search?: string;
  /** Only what belongs to this record. */
  about?: string;
  sort?: string;
  page: number;
  period: Period;
};

const some = <T>(rows: readonly T[], page: number) => rows.slice((page - 1) * ROWS, page * ROWS);

export async function readList(ask: ListAsk, veil: Veil): Promise<unknown> {
  const { page, view } = ask;
  const query = ask.search?.trim() ? veil.show(ask.search.trim()) : undefined;
  const about = ask.about ? veil.find(ask.about) : null;
  const only = (kind: RefKind) => (about?.kind === kind ? about.id : null);

  switch (ask.what) {
    case "customer_orders":
    case "stock_orders": {
      const list = await getOrders(
        {
          kind: ask.what === "stock_orders" ? "b2b" : "customer",
          view: oneOf(orderViews, view),
          query,
          shop: only("shop"),
          org: only("org"),
          person: only("person"),
        },
        page,
        ROWS,
      );
      return {
        counts: list.counts,
        total: list.total,
        // Who bought it is one more look away: open_record.
        rows: list.rows.map((row) => ({
          order: veil.ref("order", orderId(row.kind, row.id), row.number),
          number: row.number,
          status: row.status,
          stage: row.stage,
          total_rupees: rs(row.total_paisa),
          items: row.items_count,
          at: at(row.created_at),
          seller: row.seller,
          ...(row.kind === "b2b" ? { buyer: row.buyer } : null),
        })),
      };
    }
    case "shops": {
      const list = await getShops(
        {
          query,
          view: oneOf(shopViews, view),
          area: only("area"),
          sort: oneOf(shopSorts, ask.sort),
        },
        page,
        ROWS,
      );
      return {
        counts: list.counts,
        total: list.total,
        rows: list.rows.map((row) => ({
          shop: veil.ref("shop", row.id, row.name),
          name: row.name,
          status: row.status,
          area: row.area,
          online: row.is_live,
          featured: row.is_featured,
          tier: row.tier,
          orders_30_days: row.orders_30d,
          sales_30_days_rupees: rs(row.sales_30d),
          joined: at(row.created_at),
        })),
      };
    }
    case "distributors": {
      const list = await getOrgs({ query, view: oneOf(orgViews, view) }, page, ROWS);
      return {
        counts: list.counts,
        total: list.total,
        rows: list.rows.map((row) => ({
          distributor: veil.ref("org", row.id, row.name),
          name: row.name,
          status: row.status,
          area: row.area,
          orders_30_days: row.orders_30d,
          sales_30_days_rupees: rs(row.sales_30d),
          dukans_30_days: row.dukans_30d,
        })),
      };
    }
    case "people": {
      const list = await getPeople({ query, view: oneOf(peopleViews, view) }, page, ROWS);
      return {
        counts: list.counts,
        total: list.total,
        rows: list.rows.map((row) => ({
          person: veil.person(row.id, row.full_name, row.phone),
          orders: row.orders,
          spent_rupees: rs(row.spent_paisa),
          last_order: at(row.last_order_at),
          joined: at(row.created_at),
          has_dukan: row.in_dukan,
          in_distributor: row.in_org,
          on_team: row.on_team,
          blocked: row.blocked,
          wants_account_deleted: row.leaving,
        })),
      };
    }
    case "products": {
      const list = await getProducts(
        {
          query,
          view: oneOf(productViews, view),
          category: only("category"),
          brand: only("brand"),
        },
        page,
        ROWS,
      );
      return {
        counts: list.counts,
        total: list.total,
        rows: list.rows.map((row) => ({
          product: veil.ref("product", row.id, row.name),
          name: row.name,
          name_ur: row.name_ur,
          pack: row.pack_size_label,
          mrp_rupees: rs(row.mrp_paisa),
          brand: row.brand,
          category: row.category,
          shown: row.is_active,
          has_photo: row.image_path !== null,
          dukans: row.dukans,
        })),
      };
    }
    case "shelf": {
      const [shop, org] = [only("shop"), only("org")];
      if (shop) {
        const list = await getShelf(shop, { query, view: oneOf(shelfViews, view) }, page, ROWS);
        return {
          counts: list.counts,
          total: list.total,
          rows: list.rows.map((row) => ({
            item: veil.ref("item", row.id, row.name),
            name: row.name,
            pack: row.pack_size_label,
            selling_price_rupees: rs(row.selling_price_paisa),
            mrp_rupees: rs(row.mrp_paisa),
            qty_on_hand: row.qty_on_hand,
            is_visible_online: row.is_visible_online,
            is_active: row.is_active,
          })),
        };
      }
      if (org) {
        const list = await getOrgShelf(
          org,
          { query, view: oneOf(orgShelfViews, view) },
          page,
          ROWS,
        );
        return {
          counts: list.counts,
          total: list.total,
          rows: list.rows.map((row) => ({
            item: veil.ref("orgitem", row.id, row.name),
            name: row.name,
            pack: row.pack_size_label,
            trade_price_rupees: rs(row.trade_price_paisa),
            mrp_rupees: rs(row.mrp_paisa),
            is_active: row.is_active,
          })),
        };
      }
      return { error: "say whose shelf: about = a shop or an org" };
    }
    case "categories": {
      const { categories } = await getShelves();
      const names = new Map(categories.map((row) => [row.id, row.name]));
      const rows = categories.filter((row) => fits(query, row.name, row.name_ur));
      return {
        total: rows.length,
        rows: some(rows, page).map((row) => ({
          category: veil.ref("category", row.id, row.name),
          name: row.name,
          name_ur: row.name_ur,
          inside: row.parent_id ? (names.get(row.parent_id) ?? null) : null,
          products: row.products,
          shown: row.is_active,
        })),
      };
    }
    case "brands": {
      const { brands } = await getShelves();
      const rows = brands.filter((row) => fits(query, row.name, row.name_ur));
      return {
        total: rows.length,
        rows: some(rows, page).map((row) => ({
          brand: veil.ref("brand", row.id, row.name),
          name: row.name,
          name_ur: row.name_ur,
          products: row.products,
          shown: row.is_active,
        })),
      };
    }
    case "areas": {
      const rows = (await getAreas()).filter((row) => fits(query, row.name, row.name_ur));
      return {
        total: rows.length,
        rows: some(rows, page).map((row) => areaRow(row, veil)),
      };
    }
    case "coupons": {
      const rows = (await getCoupons()).filter(
        (row) => fits(query, row.code, row.title) && (!view || row.state === view),
      );
      return {
        total: rows.length,
        states: "on, off, later, ended, used_up",
        rows: some(rows, page).map((row) => ({
          coupon: veil.ref("coupon", row.id, row.code),
          code: row.code,
          // A coupon made for one person carries their name in its title.
          title: row.only_chosen ? null : row.title,
          only_for_chosen_people: row.only_chosen ? (row.people ?? true) : false,
          kind: row.kind,
          percent: row.percent,
          amount_rupees: rs(row.amount_paisa),
          min_order_rupees: rs(row.min_order_paisa),
          state: row.state,
          ends: at(row.ends_at),
          used: row.uses,
          given_rupees: rs(row.given_paisa),
          paid_by: row.paid_by,
        })),
      };
    }
    case "banners": {
      const { banners } = await getPromotions();
      return {
        total: banners.length,
        rows: some(banners, page).map((row) => ({
          banner: veil.ref("banner", row.id, row.title),
          title: row.title,
          where: row.placement,
          state: row.state,
          starts: at(row.starts_at),
          ends: at(row.ends_at),
          sort_order: row.sort_order,
        })),
      };
    }
    case "deals": {
      const { schemes, featured } = await getPromotions();
      return {
        total: schemes.length,
        rows: some(schemes, page).map((row) => ({
          deal: veil.ref("scheme", row.id, row.name),
          name: row.name,
          distributor: row.org,
          state: row.state,
          ends: at(row.ends_at),
        })),
        featured_dukans: featured.map((row) => ({
          shop: veil.ref("shop", row.id, row.name),
          name: row.name,
        })),
      };
    }
    case "reviews": {
      const list = await getReviews(
        { query, view: oneOf(reviewViews, view), shop: only("shop") ?? undefined },
        page,
      );
      return {
        counts: list.counts,
        average: list.average,
        total: list.total,
        words: "what people wrote is read on the Reviews page",
        rows: list.rows.slice(0, ROWS).map((row) => ({
          review: veil.ref("review", row.id, row.target ?? undefined),
          stars: row.rating,
          about: row.target,
          wrote_something: row.comment !== null,
          answered: row.response !== null,
          shown: row.is_published,
          at: at(row.created_at),
        })),
      };
    }
    case "leads": {
      const list = await getLeads(
        { query, area: only("area"), person: only("person") },
        oneOf(["all", ...leadStages], view),
        page,
        ROWS,
      );
      return {
        stages: list.stages.map((row) => ({
          stage: row.stage,
          count: row.count,
          expected_rupees: rs(row.expected_paisa),
        })),
        total: list.total,
        follow_ups_late: list.late,
        rows: list.rows.map((row) => leadRow(row, veil)),
      };
    }
    case "followups": {
      const list = await getFollowups(oneOf(followupViews, view), false, page);
      return {
        counts: list.counts,
        total: list.total,
        rows: list.rows.slice(0, ROWS).map((row) => ({
          task: veil.ref("task", row.id),
          kind: row.kind,
          due: at(row.due_at),
          about: row.about
            ? row.about.kind === "person"
              ? veil.person(row.about.id, row.about.name, row.about.phone)
              : veil.ref(row.about.kind, row.about.id, row.about.name)
            : null,
          about_name: row.about && row.about.kind !== "person" ? row.about.name : null,
          who_does_it: row.assigned ? veil.person(row.assigned.id, row.assigned.name) : null,
          done: at(row.done_at),
        })),
      };
    }
    case "customer_groups": {
      const list = await getGroups();
      return {
        total: list.total,
        groups: list.groups.map((row) => ({
          group: row.group,
          people: row.people,
          orders: row.orders,
          spent_rupees: rs(row.spent_paisa),
          get_notifications: row.with_push,
        })),
        tags: list.tags.length,
      };
    }
    case "group_people": {
      const group = customerGroups.find((name) => name === view) ?? null;
      const list = await getGroupPeople({ group, query, sort: "spent" }, page, ROWS);
      return {
        total: list.total,
        rows: list.rows.map((row) => ({
          person: veil.person(row.id, row.name, row.phone),
          group: row.group,
          orders: row.orders,
          spent_rupees: rs(row.spent_paisa),
          last_order: at(row.last_at),
          usual_dukan: row.shop?.name ?? null,
          blocked: row.blocked,
        })),
      };
    }
    case "risky_customers": {
      const list = await getRisky("often", page, ROWS);
      return {
        total: list.total,
        rows: list.rows.map((row) => ({
          person: veil.person(row.id, row.name, row.phone),
          orders: row.orders,
          cancelled: row.cancelled,
          not_taken_at_the_door: row.not_taken,
          lost_rupees: rs(row.lost_paisa),
          limits: row.limits,
          blocked: row.blocked,
        })),
      };
    }
    case "scores": {
      const list = await getScorecards({
        from: ask.period.from,
        to: ask.period.to,
        area: only("area"),
      });
      const rows = sorted(list.rows, ask.sort === "best" ? "best" : "worst").filter((row) =>
        fits(query, row.name),
      );
      return {
        from: ask.period.from,
        to: ask.period.to,
        good_from: list.rule.good_score,
        poor_below: list.rule.poor_score,
        all_together: scoreOut(list.totals),
        total: rows.length,
        rows: some(rows, page).map((row) => ({
          shop: veil.ref("shop", row.id, row.name),
          name: row.name,
          area: row.area,
          ...scoreOut(row),
          score_before: row.score_before,
        })),
      };
    }
    case "riders": {
      const list = await getRiders();
      return {
        riders_switched_on: list.on,
        who_gives_orders: list.assign,
        delivered_today: list.today,
        orders_now: list.jobs.map((job) => ({
          order: veil.ref("order", orderId("customer", job.order_id), job.number),
          number: job.number,
          status: job.status,
          asked: at(job.asked_at),
          rider: job.rider ? veil.ref("rider", job.rider.id, job.rider.name) : null,
          shop: job.shop.name,
          has_problem: job.problem !== null,
        })),
        total: list.riders.length,
        riders: some(list.riders, page).map((row) => riderRow(row, veil)),
      };
    }
    case "chats": {
      const list = await getChats({ view: oneOf(chatViews, view), query }, page, ROWS);
      return {
        counts: list.counts,
        total: list.total,
        colleagues_on_duty: list.on_duty,
        words: "what is written in a chat is read on the Customer care page",
        rows: list.rows.map((row) => ({
          chat: veil.ref("chat", row.id, row.counterpart.name),
          state: row.state,
          from: row.shop_id ? "dukan" : row.org_id ? "distributor" : "customer",
          urgent: row.case?.priority === "urgent",
          late: row.case?.late ?? false,
          waiting_since: at(row.case?.waiting_since),
          with_colleague: row.case?.assigned
            ? veil.person(row.case.assigned.id, row.case.assigned.name)
            : null,
        })),
      };
    }
    case "help_answers": {
      const { questions, topics } = await getHelpDesk();
      const names = new Map(topics.map((topic) => [topic.id, topic.name]));
      const rows = questions.filter((row) => fits(query, row.question, row.question_ur));
      return {
        total: rows.length,
        rows: some(rows, page).map((row) => ({
          question: row.question,
          topic: names.get(row.topic_id) ?? null,
          shown: row.is_published,
          helped: row.helped,
          did_not_help: row.not_helped,
        })),
      };
    }
    case "messages_sent": {
      const rows = await getBroadcasts();
      return {
        total: rows.length,
        rows: some(rows, page).map((row) => ({
          to:
            row.audience === "one" ? "one person" : (row.grp ?? (row.tag ? "a tag" : row.audience)),
          // One person's message may be about them.
          title: row.audience === "one" ? null : row.title,
          at: at(row.created_at),
          sent: row.sent_count,
          to_phones: row.push_count,
          opened: row.opened,
          orders_with_its_coupon: row.coupon_orders,
        })),
      };
    }
    case "planned": {
      const [rows, t] = await Promise.all([getPlanned(), panelWords()]);
      const waiting = rows.filter((row) => row.status === "waiting");
      return {
        total: waiting.length,
        how_to_cancel: "on the Activity page, tab Planned",
        rows: some(waiting, page).map((row) => ({
          what: titleOf(t, {
            action: row.preview?.action ?? `${row.kind}.saved`,
            key: row.preview?.key,
          }),
          at: at(row.run_at),
        })),
      };
    }
    case "activity": {
      const [rows, { t }] = await Promise.all([
        getActivity({ actor: only("person"), limit: ROWS }),
        getDescriber(defaultLocale),
      ]);
      return {
        rows: rows.map((row) => ({
          what: titleOf(t, { action: row.action, key: row.key, shop: row.shop_name }),
          who: row.actor_id ? veil.person(row.actor_id, row.actor_name) : "the system",
          at: at(row.created_at),
          can_be_undone: row.undo === "yes",
          through_tez: row.by_assistant,
        })),
      };
    }
  }
}

const fits = (query: string | undefined, ...texts: (string | null)[]) =>
  !query || texts.some((text) => text?.toLowerCase().includes(query.toLowerCase()));

type Area = Awaited<ReturnType<typeof getAreas>>[number];
const areaRow = (row: Area, veil: Veil) => ({
  area: veil.ref("area", row.id, row.name),
  name: row.name,
  city: row.city,
  kind: row.kind,
  delivery_fee_rupees: rs(row.delivery_fee_paisa),
  free_delivery_above_rupees: rs(row.free_delivery_above_paisa),
  min_order_rupees: rs(row.min_order_paisa),
  eta_minutes: row.eta_minutes,
  delivery_paused: row.delivery_paused,
  shown: row.is_active,
  dukans: row.dukans,
  dukans_online: row.live,
});

type LeadRow = Awaited<ReturnType<typeof getLeads>>["rows"][number];
const leadRow = (row: LeadRow, veil: Veil) => ({
  lead: veil.ref("lead", row.id, row.name),
  name: row.name,
  kind: row.kind,
  stage: row.stage,
  in_this_stage_since: at(row.stage_since),
  area: row.area,
  source: row.source,
  lost_reason: row.lost_reason,
  expected_monthly_rupees: rs(row.expected_monthly_paisa),
  who_does_it: row.assigned ? veil.person(row.assigned.id, row.assigned.name) : null,
  last_contact: at(row.last_touch_at),
  next_follow_up: row.next ? { kind: row.next.kind, due: at(row.next.due_at) } : null,
});

type RiderRow = Awaited<ReturnType<typeof getRiders>>["riders"][number];
const riderRow = (row: RiderRow, veil: Veil) => ({
  rider: veil.ref("rider", row.id, row.name),
  on_duty: row.on_duty,
  carrying: row.jobs,
  vehicle: row.vehicle,
  area: row.area,
  cash_in_hand_rupees: rs(row.cash_paisa),
  pay_owed_rupees: rs(row.owed_paisa),
  delivered_30_days: row.month.done,
  usual_minutes: row.month.minutes,
  refused: row.refused,
  is_active: row.is_active,
});

type Scored = Awaited<ReturnType<typeof getScorecards>>["totals"];
const scoreOut = (row: Scored) => ({
  score: row.score,
  band: row.band,
  orders: row.orders,
  delivered: row.delivered,
  refused_by_dukan: row.rejected,
  not_answered: row.missed,
  cancelled_by_dukan: row.dropped,
  usual_answer_minutes: row.answer_minutes,
  usual_door_minutes: row.door_minutes,
  stars: row.rating,
});

// One record --------------------------------------------------------------------------------

/** Who may answer: a desk that may not read this gets nothing instead of an error. */
const quietly = <T>(reading: Promise<T>): Promise<T | null> => reading.catch(() => null);

export async function readRecord(ref: string, veil: Veil): Promise<unknown> {
  const { kind, id } = veil.find(ref);
  switch (kind) {
    case "shop": {
      const shop = await getShop(id);
      if (!shop) return { error: "not there any more" };
      const card = await quietly(getScorecard(id));
      const { terms, storefront, stats } = shop;
      return {
        shop: veil.ref("shop", id, shop.name),
        status: shop.status,
        area: shop.area,
        joined: at(shop.created_at),
        why_rejected: known(shop.rejection_reason),
        sent_documents: shop.has_documents,
        owner: shop.owner ? veil.person(shop.owner.id, shop.owner.name, shop.owner.phone) : null,
        owner_blocked: shop.owner?.blocked ?? null,
        owner_last_seen: at(shop.owner?.last_seen_at),
        people_in_dukan: shop.staff.length,
        online: storefront.is_live,
        paused_because: known(storefront.paused_reason),
        who_decides_delivery: terms.by,
        delivery_now: {
          fee_rupees: rs(terms.now.delivery_fee_paisa),
          free_above_rupees: rs(terms.now.free_delivery_above_paisa),
          min_order_rupees: rs(terms.now.min_order_paisa),
          minutes: terms.now.eta_minutes,
        },
        commission_now_percent: (terms.deal.commission_bps ?? terms.commission_bps) / 100,
        orders_30_days: stats.orders_30d,
        sales_30_days_rupees: rs(stats.sales_30d),
        orders_ever: stats.orders,
        sales_ever_rupees: rs(stats.sales),
        cancelled_ever: stats.cancelled,
        customers: stats.customers,
        products: shop.products,
        stars: shop.rating,
        score: card?.now ? scoreOut(card.now) : null,
        ...boxes(
          "shop",
          {
            ...shop,
            ...storefront,
            ...terms.deal,
            is_featured: terms.is_featured,
          },
          veil,
        ),
      };
    }
    case "org": {
      const org = await getOrg(id);
      if (!org) return { error: "not there any more" };
      return {
        distributor: veil.ref("org", id, org.name),
        status: org.status,
        area: org.area,
        joined: at(org.created_at),
        why_rejected: known(org.rejection_reason),
        sent_documents: org.has_documents,
        people: org.members.length,
        products: org.products,
        dukans: org.dukans,
        orders_30_days: org.stats.orders_30d,
        sales_30_days_rupees: rs(org.stats.sales_30d),
        orders_ever: org.stats.orders,
        sales_ever_rupees: rs(org.stats.sales),
        cancelled_ever: org.stats.cancelled,
        stars: org.stats.rating,
        ...boxes("org", org, veil),
      };
    }
    case "person": {
      const person = await getPerson(id);
      if (!person) return { error: "not there any more" };
      const about = await quietly(getAbout("person", id));
      return {
        person: veil.person(id, person.full_name, person.phone),
        joined: at(person.created_at),
        last_seen: at(person.last_seen_at),
        gets_notifications: person.has_push,
        blocked: person.block ? { since: at(person.block.at) } : false,
        blocked_before: person.blocked_before,
        on_team: person.team?.role ?? null,
        dukans: person.shops.map((shop) => ({
          shop: veil.ref("shop", shop.id, shop.name),
          name: shop.name,
          role: shop.role,
        })),
        distributors: person.orgs.map((org) => ({
          distributor: veil.ref("org", org.id, org.name),
          name: org.name,
          role: org.role,
        })),
        orders: person.stats.orders,
        delivered: person.stats.delivered,
        cancelled: person.stats.cancelled,
        spent_rupees: rs(person.stats.spent_paisa),
        first_order: at(person.stats.first_order_at),
        last_order: at(person.stats.last_order_at),
        wants_account_deleted: person.deletion?.status ?? null,
        follow_ups_open: about?.tasks.filter((task) => task.done_at === null).length ?? null,
        ...boxes("person", { ...about }, veil),
      };
    }
    case "order": {
      const wanted = orderOf(id);
      const order = await getOrder(wanted.kind, wanted.id);
      if (!order) return { error: "not there any more" };
      const { buyer, seller } = order;
      return {
        order: veil.ref("order", id, order.number),
        number: order.number,
        kind: order.kind === "b2b" ? "stock order" : "customer order",
        status: order.status,
        stage: order.stage,
        at: at(order.created_at),
        waits_for: order.clock ? { step: order.clock.step, due: at(order.clock.due) } : null,
        why_stopped: known(order.reason),
        stopped_by: order.cancelled_by === "buyer" ? "buyer" : order.cancelled_by ? "team" : null,
        seller: seller.id
          ? veil.ref(seller.kind === "org" ? "org" : "shop", seller.id, seller.name)
          : null,
        seller_name: seller.name,
        buyer: buyer.id
          ? buyer.kind === "person"
            ? veil.person(buyer.id, buyer.name, buyer.phone)
            : veil.ref(buyer.kind, buyer.id, buyer.name)
          : null,
        buyer_orders: buyer.orders,
        buyer_cancelled: buyer.cancelled,
        has_a_note: order.notes !== null,
        payment: order.payment,
        bill_rupees: {
          items: rs(order.bill.subtotal),
          discount: rs(order.bill.discount),
          delivery: rs(order.bill.delivery_fee),
          total: rs(order.bill.total),
        },
        items: order.items.map((item) => ({
          name: item.name,
          quantity: item.qty,
          price_rupees: rs(item.unit_price_paisa),
        })),
        stars: order.review?.rating ?? null,
        can_become: [nextStep(order.kind, order.status), stopStep(order.kind, order.status)].filter(
          (step) => step !== null,
        ),
      };
    }
    case "product": {
      const product = await getProduct(id);
      if (!product) return { error: "not there any more" };
      return {
        product: veil.ref("product", id, product.name),
        brand: product.brand,
        category: product.category,
        has_photo: product.image_path !== null,
        dukans: product.dukans.count,
        lowest_price_rupees: rs(product.dukans.lowest_paisa),
        highest_price_rupees: rs(product.dukans.highest_paisa),
        distributors: product.distributors,
        ...boxes("product", product, veil),
      };
    }
    case "lead": {
      const lead = await getLead(id);
      if (!lead) return { error: "not there any more" };
      return {
        ...leadRow(lead, veil),
        became: lead.became ? veil.ref(lead.became.kind, lead.became.id, lead.became.name) : null,
        tags: lead.tags.length,
        ...boxes("lead", { ...lead, tags: undefined }, veil),
      };
    }
    case "rider": {
      const rider = await getRider(id);
      if (!rider) return { error: "not there any more" };
      return { ...riderRow(rider, veil), ...boxes("rider", rider, veil) };
    }
    case "area": {
      const area = (await getAreas()).find((row) => row.id === id);
      return area
        ? { ...areaRow(area, veil), ...boxes("area", { ...area, pause_reason: null }, veil) }
        : { error: "not there any more" };
    }
    case "category":
    case "brand": {
      const shelves = await getShelves();
      const row =
        kind === "category"
          ? shelves.categories.find((item) => item.id === id)
          : shelves.brands.find((item) => item.id === id);
      return row
        ? {
            [kind]: veil.ref(kind, id, row.name),
            products: row.products,
            ...boxes(kind, row, veil),
          }
        : { error: "not there any more" };
    }
    case "coupon": {
      const coupon = (await getCoupons()).find((row) => row.id === id);
      if (!coupon) return { error: "not there any more" };
      return {
        coupon: veil.ref("coupon", id, coupon.code),
        code: coupon.code,
        state: coupon.state,
        used: coupon.uses,
        given_rupees: rs(coupon.given_paisa),
        only_for_chosen_people: coupon.only_chosen ? (coupon.people ?? true) : false,
        dukans: coupon.shops.map((shop) => shop.name),
        ...boxes(
          "coupon",
          coupon.only_chosen ? { ...coupon, title: null, title_ur: null } : coupon,
          veil,
        ),
      };
    }
    case "banner":
    case "scheme": {
      const { banners, schemes } = await getPromotions();
      const row =
        kind === "banner"
          ? banners.find((item) => item.id === id)
          : schemes.find((item) => item.id === id);
      return row
        ? { state: row.state, ...boxes(kind, row, veil) }
        : { error: "not there any more" };
    }
    default:
      return {
        fields: (changeable[kind] ?? []).map(describeColumn),
        more: "the rest of it is on its page in the panel",
      };
  }
}

/** Anything by its name or number, in all the panel. */
export async function find(search: string, veil: Veil): Promise<unknown> {
  const query = veil.show(search.trim()).slice(0, 80);
  if (query.length < 2) return { error: "at least two letters" };
  const found = await read("admin_find", { p_query: query, p_each: 6 }, foundSchema);
  return found.map((row) => {
    const status = row.status;
    switch (row.kind) {
      case "person":
        return { person: veil.person(row.id, row.title), status };
      case "customer_order":
      case "order": {
        const kind = row.kind === "order" ? "b2b" : "customer";
        return {
          order: veil.ref("order", orderId(kind, row.id), row.title),
          number: row.title,
          status,
        };
      }
      default:
        return { [row.kind]: veil.ref(row.kind, row.id, row.title), name: row.title, status };
    }
  });
}

// Numbers -----------------------------------------------------------------------------------

/** How things stand this minute. */
export async function readNow(desks: readonly string[], veil: Veil): Promise<unknown> {
  const [today, badges, live] = await Promise.all([
    quietly(read("admin_overview", { p_range: "today" }, overviewSchema)),
    getAdminBadges(),
    quietly(getLive(null)),
  ]);
  // A desk's number is 0 for people without that desk: say nothing instead of "nothing waits".
  const waits = (desk: Desk, name: string, count: number) =>
    desks.includes(desk) ? { [name]: count } : null;
  return {
    waiting_for_the_team: {
      ...waits("people", "new_dukans_and_distributors", badges.approvals),
      ...waits("orders", "orders_nobody_answered", badges.orders),
      ...waits("orders", "orders_late_now", badges.live),
      ...waits("support", "chats", badges.support),
      ...waits("crm", "follow_ups_due", badges.crm),
      ...waits("people", "accounts_to_delete", badges.customers),
    },
    today: today && {
      customer_sales_rupees: rs(today.kpis.customer_paisa),
      customer_orders: today.kpis.customer_orders,
      stock_sales_rupees: rs(today.kpis.b2b_paisa),
      stock_orders: today.kpis.b2b_orders,
      people_who_ordered: today.kpis.customers,
      new_accounts: today.kpis.new_users,
      new_dukans: today.kpis.new_shops,
      new_distributors: today.kpis.new_orgs,
    },
    yesterday_until_now: today && {
      customer_sales_rupees: rs(today.previous.customer_paisa),
      customer_orders: today.previous.customer_orders,
    },
    all: today?.totals ?? null,
    live: live && {
      orders_on_the_way: live.counts,
      delivered_today: live.today.delivered,
      cancelled_today: live.today.cancelled,
      not_answered_today: live.today.missed,
      usual_answer_minutes: live.today.answer_minutes,
      usual_door_minutes: live.today.door_minutes,
      late: live.rows
        .filter((row) => Date.parse(row.due) < live.now)
        .slice(0, 10)
        .map((row) => ({
          order: veil.ref("order", orderId("customer", row.id), row.number),
          number: row.number,
          waits_for: row.step,
          since: at(row.since),
          shop: veil.ref("shop", row.shop.id, row.shop.name),
          shop_name: row.shop.name,
        })),
      dukans_closed_by_the_panel: live.closed.map((row) => ({
        shop: veil.ref("shop", row.id, row.name),
        name: row.name,
      })),
    },
  };
}

export const reportParts = [
  "sales",
  "customers",
  "money",
  "crm",
  "customer_care",
  "automatic",
] as const;
export type ReportPart = (typeof reportParts)[number];
const TOP = 10;

export async function readReport(
  part: ReportPart,
  { from, to }: Period,
  about: string | undefined,
  veil: Veil,
): Promise<unknown> {
  const area = about ? veil.find(about, "area").id : null;
  switch (part) {
    case "sales": {
      const report = await getReport({ from, to, area });
      const totals = (row: typeof report.totals) => ({
        orders: row.orders,
        delivered: row.delivered,
        cancelled: row.cancelled,
        sales_rupees: rs(row.sales_paisa),
        average_order_rupees: rs(row.average_paisa),
        discount_rupees: rs(row.discount_paisa),
        usual_delivery_minutes: row.delivery_minutes,
        customers: row.customers,
        new_customers: row.new_customers,
        stock_orders: row.b2b_orders,
        stock_sales_rupees: rs(row.b2b_sales_paisa),
      });
      return {
        from,
        to,
        now: totals(report.totals),
        same_days_before: totals(report.previous),
        days:
          report.days.length <= 31
            ? report.days.map((row) => [row.day, row.orders, rs(row.sales_paisa)])
            : "too many to list",
        days_are: "[day, orders, rupees]",
        orders_by_hour_0_to_23: report.hours,
        dukans: report.dukans.slice(0, TOP).map((row) => ({
          shop: veil.ref("shop", row.id, row.name),
          name: row.name,
          orders: row.orders,
          cancelled: row.cancelled,
          sales_rupees: rs(row.sales_paisa),
        })),
        areas: report.areas.slice(0, TOP).map((row) => ({
          name: row.name,
          orders: row.orders,
          sales_rupees: rs(row.sales_paisa),
        })),
        categories: report.categories
          .slice(0, TOP)
          .map((row) => ({ name: row.name, sold: row.qty, sales_rupees: rs(row.sales_paisa) })),
        products: report.products
          .slice(0, TOP)
          .map((row) => ({ name: row.name, sold: row.qty, sales_rupees: rs(row.sales_paisa) })),
        why_cancelled: report.reasons
          .slice(0, TOP)
          .map((row) => ({ reason: known(row.reason), orders: row.orders })),
      };
    }
    case "customers": {
      const report = await getCustomerReport({ from, to, area });
      const totals = (row: typeof report.totals) => ({
        customers: row.customers,
        first_time: row.fresh,
        came_back: row.again,
        orders: row.orders,
        spent_rupees: rs(row.spent_paisa),
        usual_days_between_orders: row.gap_days,
      });
      return {
        from,
        to,
        now: totals(report.totals),
        same_days_before: totals(report.previous),
        opened_the_app: {
          people: report.opened.people,
          last_7_days: report.opened.week,
          last_day: report.opened.day,
          platforms: report.opened.platforms,
        },
      };
    }
    case "money": {
      const money = await getMoney({ from, to });
      return {
        from,
        to,
        usual_commission_percent: money.commission_bps / 100,
        totals_rupees: Object.fromEntries(
          Object.entries(money.totals).map(([name, value]) =>
            name.endsWith("_paisa") ? [name.replace("_paisa", ""), rs(value)] : [name, value],
          ),
        ),
        balance_is: "plus: the dukan owes TezDukan; minus: TezDukan owes the dukan",
        dukans: [...money.dukans]
          .sort((a, b) => Math.abs(b.balance_paisa) - Math.abs(a.balance_paisa))
          .slice(0, ROWS)
          .map((row) => ({
            shop: veil.ref("shop", row.id, row.name),
            name: row.name,
            balance_rupees: rs(row.balance_paisa),
            orders: row.orders,
            sales_rupees: rs(row.sales_paisa),
            commission_rupees: rs(row.commission_paisa),
            received_rupees: rs(row.received_paisa),
          })),
      };
    }
    case "crm": {
      const results = await getResults({ from, to });
      return {
        from,
        to,
        new_leads: results.made,
        now_live: results.live,
        lost: results.lost,
        still_open: results.open,
        expected_monthly_rupees: rs(results.expected_paisa),
        calls: results.calls,
        visits: results.visits,
        usual_days_until_live: results.days_to_live,
        stages: results.funnel,
        why_lost: results.reasons,
        sources: results.sources,
        team: results.team.map((row) => ({
          person: veil.person(row.id, row.name),
          calls: row.calls,
          visits: row.visits,
          open: row.open,
          now_live: row.live,
          late: row.late,
        })),
      };
    }
    case "customer_care": {
      const team = await getCareTeam({ from, to });
      return {
        from,
        to,
        promised_minutes: team.answer_minutes,
        totals: team.totals,
        colleagues: team.people.map((row) => ({
          person: veil.person(row.id, row.name),
          on_duty: row.duty_since !== null,
          chats: row.chats,
          usual_first_answer_minutes: row.first_minutes,
          answered_in_time: row.in_time,
          stars: row.stars,
          waiting: row.waiting,
        })),
      };
    }
    case "automatic": {
      const rules = await getRuleResults();
      const gift = (row: typeof rules.gifts.welcome) => ({
        people_now: row.now,
        sent: row.sent,
        used: row.used,
        given_rupees: rs(row.off_paisa),
        sales_rupees: rs(row.sales_paisa),
      });
      return {
        days: "the last 30",
        welcome_coupon: gift(rules.gifts.welcome),
        come_back_coupon: gift(rules.gifts.back),
        thank_you_coupon: gift(rules.gifts.thanks),
        calls_to_new_dukans: rules.tasks.dukan_new,
        calls_to_quiet_dukans: rules.tasks.dukan_quiet,
        calls_after_bad_reviews: rules.tasks.review_bad,
        reminders_of_dues: { sent: rules.dues.sent, paid_rupees: rs(rules.dues.paid_paisa) },
      };
    }
  }
}

/** Areas in words, for a field that takes them ("rush only in these areas"). */
export const areaNames = async (ids: unknown, veil: Veil): Promise<string[]> => {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const names = new Map((await areaOptions()).map((option) => [option.value, option.label]));
  return ids.map((id) => veil.ref("area", String(id), names.get(String(id))));
};
