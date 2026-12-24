import "server-only";
import { getTranslations } from "next-intl/server";
import { localName } from "@/features/ordering/labels";
import type { Locale } from "@/i18n/locales";
import { businessDay, formatTime } from "@/lib/format";
import { formatPkMobile } from "@/lib/phone";
import { getProducts, productViews } from "../catalog/data";
import { type Cell, rupees } from "../core/csv";
import { first, idOf, oneOf, type Params } from "../core/params";
import { periodOf } from "../core/period";
import { getBookSince, getMoney } from "../money/data";
import { getGroupPeople, getLeads } from "../crm/data";
import { leadFilterOf } from "../crm/filter";
import { customerGroups, groupSorts, leadStages } from "../crm/schemas";
import { getOrders, orderKinds, orderViews } from "../orders/data";
import { getOrgs, orgViews } from "../orgs/data";
import { getPeople, peopleViews } from "../people/data";
import { getRisky, getScorecards, riskViews } from "../quality/data";
import { getReport, reportLists } from "../reports/data";
import { getShops, shopSorts, shopViews } from "../shops/data";
import { getCareCases, getCareTeam } from "../support/data";
import { everyPage } from "./pages";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;
type Asked = { t: T; locale: Locale; params: Params; today: string };

type Sheet = {
  /** Said in the name of the file: a period, or a dukan. */
  about?: string;
  heads: string[];
  rows: Cell[][];
  /** How many there are; more than `rows` when the file was cut. */
  total: number;
  shop?: string;
};

// Days as 2026-12-24: Excel reads 01/12/2026 as January in half the world, and this never.
const day = (iso: string | null) => (iso === null ? null : businessDay(iso));
const phone = (number: string | null) => (number === null ? null : formatPkMobile(number));

const heading = (t: T, names: string[]) =>
  names.map((name) => t(`files.heads.${name}` as "files.heads.name"));
const yes = (t: T, value: boolean) => t(value ? "files.yes" : "files.no");
/** A known word in the reader's language, or the word itself. */
const word = (t: T, path: string, value: string) =>
  t.has(`${path}.${value}` as "status.pending") ? t(`${path}.${value}` as "status.pending") : value;
const searched = (params: Params) => first(params.q)?.trim() || undefined;
const whole = <Row>(rows: Row[], cells: (row: Row) => Cell[]) => ({
  rows: rows.map(cells),
  total: rows.length,
});

async function shops({ t, params }: Asked): Promise<Sheet> {
  const filter = {
    query: searched(params),
    view: oneOf(shopViews, params.view),
    area: idOf(params.area),
    sort: oneOf(shopSorts, params.sort),
  };
  const { rows, total } = await everyPage((page, size) => getShops(filter, page, size));
  return {
    heads: heading(t, [
      "name",
      "status",
      "online",
      "area",
      "owner",
      "phone",
      "kind",
      "tier",
      "orders30",
      "sales30",
      "joined",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      word(t, "status", row.status),
      yes(t, row.is_live),
      row.area,
      row.owner_name,
      phone(row.phone),
      word(t, "options.kind", row.kind),
      word(t, "options.tier", row.tier),
      row.orders_30d,
      rupees(row.sales_30d),
      day(row.created_at),
    ]),
  };
}

async function orgs({ t, params }: Asked): Promise<Sheet> {
  const filter = { query: searched(params), view: oneOf(orgViews, params.view) };
  const { rows, total } = await everyPage((page, size) => getOrgs(filter, page, size));
  return {
    heads: heading(t, [
      "name",
      "status",
      "area",
      "phone",
      "dukans30",
      "orders30",
      "sales30",
      "joined",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      word(t, "status", row.status),
      row.area,
      phone(row.phone),
      row.dukans_30d,
      row.orders_30d,
      rupees(row.sales_30d),
      day(row.created_at),
    ]),
  };
}

async function people({ t, params }: Asked): Promise<Sheet> {
  const filter = { query: searched(params), view: oneOf(peopleViews, params.view) };
  const { rows, total } = await everyPage((page, size) => getPeople(filter, page, size));
  return {
    heads: heading(t, [
      "name",
      "phone",
      "role",
      "orders",
      "spent",
      "lastOrder",
      "joined",
      "lastSeen",
      "blocked",
    ]),
    total,
    rows: rows.map((row) => {
      const roles = [
        row.on_team ? t("users.roles.team") : null,
        row.in_dukan ? t("users.roles.dukandar") : null,
        row.in_org ? t("users.roles.distributor") : null,
      ].filter((role) => role !== null);
      return [
        row.full_name,
        phone(row.phone),
        roles.length > 0 ? roles.join(", ") : t("users.roles.customer"),
        row.orders,
        rupees(row.spent_paisa),
        day(row.last_order_at),
        day(row.created_at),
        day(row.last_seen_at),
        yes(t, row.blocked),
      ];
    }),
  };
}

async function orders({ t, locale, params }: Asked): Promise<Sheet> {
  const filter = {
    kind: oneOf(orderKinds, params.kind),
    view: oneOf(orderViews, params.view),
    query: searched(params),
    shop: idOf(params.shop),
    org: idOf(params.org),
    person: idOf(params.person),
  };
  const [{ rows, total }, customer, b2b] = await Promise.all([
    everyPage((page, size) => getOrders(filter, page, size)),
    getTranslations({ locale, namespace: "customerOrders.status" }),
    getTranslations({ locale, namespace: "ordering.status" }),
  ]);
  const step = (kind: "customer" | "b2b", status: string) =>
    kind === "customer"
      ? customer.has(status as "placed")
        ? customer(status as "placed")
        : status
      : b2b.has(status as "new")
        ? b2b(status as "new")
        : status;
  return {
    heads: heading(t, [
      "number",
      "orderKind",
      "status",
      "date",
      "time",
      "seller",
      "buyer",
      "phone",
      "items",
      "total",
    ]),
    total,
    rows: rows.map((row) => [
      row.number,
      t(`orders.kindOne.${row.kind}`),
      step(row.kind, row.status),
      day(row.created_at),
      formatTime(row.created_at),
      row.seller,
      row.buyer,
      phone(row.phone),
      row.items_count,
      rupees(row.total_paisa),
    ]),
  };
}

async function products({ t, params }: Asked): Promise<Sheet> {
  const filter = {
    query: searched(params),
    view: oneOf(productViews, params.view),
    category: idOf(params.category),
    brand: idOf(params.brand),
  };
  const { rows, total } = await everyPage((page, size) => getProducts(filter, page, size));
  return {
    heads: heading(t, [
      "name",
      "nameUr",
      "pack",
      "brand",
      "category",
      "barcode",
      "mrp",
      "photo",
      "shown",
      "dukans",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      row.name_ur,
      row.pack_size_label,
      row.brand,
      row.category,
      row.barcode,
      row.mrp_paisa === null ? null : rupees(row.mrp_paisa),
      yes(t, row.image_path !== null),
      yes(t, row.is_active),
      row.dukans,
    ]),
  };
}

async function money({ t, params, today }: Asked): Promise<Sheet> {
  const period = periodOf(params, today);
  const { dukans } = await getMoney(period);
  return {
    about: `${period.from}-to-${period.to}`,
    heads: heading(t, [
      "name",
      "area",
      "phone",
      "rate",
      "delivered",
      "sales",
      "commission",
      "coupons",
      "received",
      "paidOut",
      "balance",
    ]),
    ...whole(dukans, (dukan) => [
      dukan.name,
      dukan.area,
      phone(dukan.phone),
      dukan.rate_bps / 100,
      dukan.orders,
      rupees(dukan.sales_paisa),
      rupees(dukan.commission_paisa),
      rupees(dukan.coupon_paisa),
      rupees(dukan.received_paisa),
      rupees(dukan.paid_out_paisa),
      rupees(dukan.balance_paisa),
    ]),
  };
}

/** One dukan's book. Crossed-out lines are there too, and say that they do not count. */
async function dues({ t, params, today }: Asked): Promise<Sheet | null> {
  const id = idOf(params.shop);
  if (!id) return null;
  const period = periodOf(params, today);
  const book = await getBookSince(id, period.from);
  const rows = book.rows
    .filter((row) => row.happened_on >= period.from && row.happened_on <= period.to)
    .toReversed();
  const slug = book.shop.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return {
    about: [slug, `${period.from}-to-${period.to}`].filter(Boolean).join("-"),
    shop: id,
    heads: heading(t, [
      "date",
      "what",
      "number",
      "rate",
      "bill",
      "method",
      "reference",
      "note",
      "amount",
      "counts",
      "writtenBy",
    ]),
    ...whole(rows, (row) => [
      row.happened_on,
      t(`money.lines.${row.kind}`),
      row.order_number,
      row.rate_bps === null ? null : row.rate_bps / 100,
      row.base_paisa === null ? null : rupees(row.base_paisa),
      row.method === null ? null : word(t, "orders.pay", row.method),
      row.reference,
      row.note,
      rupees(row.amount_paisa),
      yes(t, !row.voided),
      row.by_name,
    ]),
  };
}

async function leads({ t, params }: Asked): Promise<Sheet> {
  const filter = leadFilterOf(params);
  const stage = leadStages.find((item) => item === first(params.stage));
  const { rows, total } = await everyPage((page, size) =>
    getLeads(filter, stage ?? "all", page, size),
  );
  return {
    about: stage,
    heads: heading(t, [
      "name",
      "kind",
      "stage",
      "contact",
      "phone",
      "whatsapp",
      "area",
      "address",
      "source",
      "expected",
      "assigned",
      "tags",
      "nextStep",
      "nextOn",
      "lostWhy",
      "added",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      t(`options.kind.${row.kind}`),
      t(`options.stage.${row.stage}`),
      row.contact_name,
      phone(row.phone),
      phone(row.whatsapp),
      row.area,
      row.address,
      t(`options.source.${row.source}`),
      row.expected_monthly_paisa === null ? null : rupees(row.expected_monthly_paisa),
      row.assigned?.name ?? null,
      row.tags.join(", "),
      row.next?.title ?? null,
      day(row.next?.due_at ?? null),
      row.lost_reason === null ? null : t(`options.lost_reason.${row.lost_reason}`),
      day(row.created_at),
    ]),
  };
}

/** One group of customers, or everyone with a tag. */
async function group({ t, params }: Asked): Promise<Sheet> {
  const tag = first(params.tag)?.slice(0, 24) || undefined;
  const chosen = tag ? null : oneOf(customerGroups, params.group);
  const filter = {
    group: chosen,
    tag,
    query: searched(params),
    sort: oneOf(groupSorts, params.sort),
  };
  const { rows, total } = await everyPage((page, size) => getGroupPeople(filter, page, size));
  return {
    about: chosen ?? undefined,
    heads: heading(t, [
      "name",
      "phone",
      "group",
      "orders",
      "spent",
      "firstOrder",
      "lastOrder",
      "favourite",
      "tags",
      "joined",
      "alerts",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      phone(row.phone),
      t(`crm.groups.names.${row.group}`),
      row.orders,
      rupees(row.spent_paisa),
      day(row.first_at),
      day(row.last_at),
      row.shop?.name ?? null,
      row.tags.join(", "),
      day(row.joined_at),
      yes(t, row.with_push),
    ]),
  };
}

/** How well each dukan served in the chosen days, as on the quality page. */
async function scores({ t, params, today }: Asked): Promise<Sheet> {
  const period = periodOf(params, today);
  const { rows } = await getScorecards({ ...period, area: idOf(params.area) });
  const share = (value: number | null) => (value === null ? null : Math.round(value * 100));
  return {
    about: `${period.from}-to-${period.to}`,
    heads: heading(t, [
      "name",
      "area",
      "phone",
      "score",
      "standing",
      "orders",
      "delivered",
      "refused",
      "missed",
      "dropped",
      "keptShare",
      "timeShare",
      "answerMinutes",
      "doorMinutes",
      "stars",
      "closings",
    ]),
    ...whole(rows, (row) => [
      row.name,
      row.area,
      phone(row.phone),
      row.score,
      t(`quality.bands.${row.band}`),
      row.orders,
      row.delivered,
      row.rejected,
      row.missed,
      row.dropped,
      share(row.kept_share),
      share(row.time_share),
      row.answer_minutes,
      row.door_minutes,
      row.rating,
      row.closings,
    ]),
  };
}

/** Customers who cancel often, or those with limits of their own. */
async function risky({ t, params }: Asked): Promise<Sheet> {
  const view = oneOf(riskViews, params.view);
  const { rows, total } = await everyPage((page, size) => getRisky(view, page, size));
  return {
    heads: heading(t, [
      "name",
      "phone",
      "orders",
      "delivered",
      "changedMind",
      "notTaken",
      "worth",
      "lastOrder",
      "limits",
      "blocked",
    ]),
    total,
    rows: rows.map((row) => [
      row.name,
      phone(row.phone),
      row.orders,
      row.delivered,
      row.cancelled,
      row.not_taken,
      rupees(row.lost_paisa),
      day(row.last_at),
      t(`options.limits.${row.limits}`),
      yes(t, row.blocked),
    ]),
  };
}

/** Every question that reached the team, with how fast and how well it was answered. */
async function chats({ t, params, today }: Asked): Promise<Sheet> {
  const period = periodOf(params, today);
  const { rows, total } = await everyPage((page, size) => getCareCases(period, page, size));
  return {
    about: `${period.from}-to-${period.to}`,
    heads: heading(t, [
      "date",
      "time",
      "name",
      "phone",
      "topic",
      "urgent",
      "helper",
      "firstAnswer",
      "solved",
      "stars",
      "said",
    ]),
    total,
    rows: rows.map((row) => [
      day(row.asked_at),
      formatTime(row.asked_at),
      row.name,
      phone(row.phone),
      row.topic,
      yes(t, row.priority === "urgent"),
      row.who,
      // Where the team wrote first there was nothing to answer.
      row.opened_by === "person" ? row.first_minutes : null,
      day(row.closed_at),
      row.stars,
      row.said,
    ]),
  };
}

/** What each helper did in the chosen days. */
async function helpers({ t, params, today }: Asked): Promise<Sheet> {
  const period = periodOf(params, today);
  const { people: team } = await getCareTeam(period);
  return {
    about: `${period.from}-to-${period.to}`,
    heads: heading(t, [
      "name",
      "chats",
      "solvedChats",
      "messages",
      "firstAnswer",
      "inTimeShare",
      "stars",
      "ratings",
      "dutyHours",
    ]),
    ...whole(team, (row) => [
      row.name,
      row.chats,
      row.finished,
      row.messages,
      row.first_minutes,
      row.in_time === null ? null : Math.round(row.in_time * 100),
      row.stars,
      row.ratings,
      Math.round(row.duty_minutes / 6) / 10,
    ]),
  };
}

async function report(what: string, { t, locale, params, today }: Asked): Promise<Sheet> {
  const period = periodOf(params, today);
  const answer = await getReport({ ...period, area: idOf(params.area) });
  const list = oneOf(reportLists, what);
  const about = `${period.from}-to-${period.to}`;
  switch (list) {
    case "dukans":
      return {
        about,
        heads: heading(t, ["name", "area", "orders", "delivered", "cancelled", "sales"]),
        ...whole(answer.dukans, (row) => [
          row.name,
          row.area,
          row.orders,
          row.delivered,
          row.cancelled,
          rupees(row.sales_paisa),
        ]),
      };
    case "areas":
      return {
        about,
        heads: heading(t, ["area", "orders", "sales"]),
        ...whole(answer.areas, (row) => [
          row.name ? localName({ name: row.name, name_ur: row.name_ur }, locale) : null,
          row.orders,
          rupees(row.sales_paisa),
        ]),
      };
    case "categories":
      return {
        about,
        heads: heading(t, ["category", "pieces", "goods"]),
        ...whole(answer.categories, (row) => [
          row.name ? localName({ name: row.name, name_ur: row.name_ur }, locale) : null,
          row.qty,
          rupees(row.sales_paisa),
        ]),
      };
    case "best":
      return {
        about,
        heads: heading(t, ["name", "nameUr", "pieces", "dukans", "goods"]),
        ...whole(answer.products, (row) => [
          row.name,
          row.name_ur,
          row.qty,
          row.dukans,
          rupees(row.sales_paisa),
        ]),
      };
    case "days":
      return {
        about,
        heads: heading(t, ["date", "orders", "sales", "stockSales"]),
        ...whole(answer.days, (row) => [
          row.day,
          row.orders,
          rupees(row.sales_paisa),
          rupees(row.b2b_paisa),
        ]),
      };
  }
}

const lists: Record<string, (asked: Asked) => Promise<Sheet | null>> = {
  shops,
  orgs,
  people,
  orders,
  products,
  money,
  dues,
  leads,
  group,
  scores,
  risky,
  chats,
  helpers,
};

/** The rows of one list with the filters of its page, or null when there is no such list. */
export async function makeSheet(
  what: string,
  locale: Locale,
  params: Params,
): Promise<Sheet | null> {
  const asked = {
    t: await getTranslations({ locale, namespace: "admin" }),
    locale,
    params,
    today: businessDay(),
  };
  const sheet = lists[what]
    ? await lists[what](asked)
    : (reportLists as readonly string[]).includes(what)
      ? await report(what, asked)
      : null;
  if (sheet && sheet.total > sheet.rows.length) {
    // Never cut without saying so, in the file itself.
    sheet.rows.push([asked.t("files.cut", { shown: sheet.rows.length, total: sheet.total })]);
  }
  return sheet;
}
