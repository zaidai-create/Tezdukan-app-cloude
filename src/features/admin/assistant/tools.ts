import "server-only";
import type { FunctionDeclaration } from "@/lib/ai/gemini";
import { businessDay } from "@/lib/format";
import { contentLocales } from "../content/locales";
import { getContent } from "../content/data";
import { findWords, wrongWords } from "../content/words";
import { areaOptions } from "../core/areas";
import { panelWords } from "../core/describe";
import { fromLocalMoment } from "../core/fields";
import { oneOf } from "../core/params";
import { type Period, periodKeys, periodOf } from "../core/period";
import { getOrder } from "../orders/data";
import { stopStep } from "../orders/steps";
import { getPerson } from "../people/data";
import { getFlags, getSettings } from "../settings/data";
import { settingSpecs } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import {
  addable,
  BadValue,
  changeable,
  type Column,
  columnOf,
  describeColumn,
  fromColumn,
  nameOf,
  readChanges,
} from "./columns";
import { type Place, recordHref } from "./links";
import { type Prepared, prepare } from "./prepare";
import {
  areaNames,
  find,
  listNames,
  listViews,
  orderOf,
  readList,
  readNow,
  readRecord,
  readReport,
  reportParts,
} from "./reads";
import type { TezCard } from "./schemas";
import type { Veil } from "./veil";

/** One question to Tez while it is being answered. */
export type Turn = {
  veil: Veil;
  desks: readonly string[];
  places: Place[];
  cards: TezCard[];
  links: { href: string; place?: Place; ref?: string }[];
  /** The question as it left, kept with every change that came out of it. */
  asked: string;
};

export type Tool = {
  declaration: FunctionDeclaration;
  run: (args: Args, turn: Turn) => Promise<unknown>;
};

/** What the model sent, read with care: it may leave things out or send another type. */
export class Args {
  constructor(private readonly given: Record<string, unknown>) {}

  text(name: string): string | undefined {
    const value = this.given[name];
    if (typeof value === "string") return value.trim() || undefined;
    return typeof value === "number" || typeof value === "boolean" ? String(value) : undefined;
  }

  need(name: string): string {
    const value = this.text(name);
    if (value === undefined) throw new BadValue(`${name} is missing`);
    return value;
  }

  page(): number {
    const page = Number(this.text("page") ?? 1);
    return Number.isInteger(page) && page > 0 && page < 1000 ? page : 1;
  }

  /** Days as "month", "last"… or two dates. */
  period(): Period {
    return periodOf(
      { period: this.text("period"), from: this.text("from"), to: this.text("to") },
      businessDay(),
    );
  }

  changes(name: string): { field: string; value: string }[] {
    const list = this.given[name];
    if (!Array.isArray(list)) return [];
    return list.flatMap((item: unknown) => {
      if (typeof item !== "object" || item === null) return [];
      const { field, value } = item as Record<string, unknown>;
      if (typeof field !== "string") return [];
      const said = Array.isArray(value) ? value.join(", ") : value;
      return [
        { field: field.trim(), value: said === null || said === undefined ? "" : String(said) },
      ];
    });
  }

  /** A time to come on a Pakistani clock. */
  later(): string | null {
    const said = this.text("at");
    if (!said) return null;
    const iso = fromLocalMoment(said.replace(" ", "T").slice(0, 16));
    if (!iso) throw new BadValue("at: YYYY-MM-DDTHH:MM, Pakistani time");
    return iso;
  }
}

const text = (description: string) => ({ type: "STRING", description });
const pick = (options: readonly string[], description: string) => ({
  type: "STRING",
  enum: [...options],
  description,
});
const fieldsList = (description: string) => ({
  type: "ARRAY",
  description,
  items: {
    type: "OBJECT",
    properties: { field: { type: "STRING" }, value: { type: "STRING" } },
    required: ["field", "value"],
  },
});
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "OBJECT",
  properties,
  required,
});
const later = text(
  "Only when it should happen later: YYYY-MM-DDTHH:MM, Pakistani time. Leave it out for now.",
);
const page = { type: "INTEGER", description: "Next rows: 2, 3… 15 rows on each." };
const days = {
  period: pick(periodKeys, "month: this month · last: last month · week: last 7 days · days30"),
  from: text("Or a first day, YYYY-MM-DD"),
  to: text("and a last day, YYYY-MM-DD"),
};

/** Writes the changes down as cards. The model hears what is on them, never that it is done. */
async function propose(changes: Prepared[], at: string | null, turn: Turn) {
  const made: TezCard[] = [];
  for (const change of changes) {
    if (turn.cards.length >= MOST_CARDS) {
      throw new BadValue(
        `no more than ${MOST_CARDS} changes in one answer; do the rest after these`,
      );
    }
    const card = await prepare(change, at, turn);
    turn.cards.push(card);
    made.push(card);
  }
  return {
    waiting_for_confirm: true,
    not_done_yet: "the person sees a card and has to press Confirm",
    cards: made.map((card) => ({
      about: card.title,
      changes: card.lines.map((line) => ({
        field: line.label,
        before: shortly(line.before),
        after: shortly(line.after),
      })),
      planned_for: card.at,
    })),
  };
}
const MOST_CARDS = 12;
/** Long texts stay on the card: what is in them now may hold a name or a number. */
const shortly = (value: string | null) =>
  value === null ? null : value.length > 40 ? "(a longer text)" : value;

const settingGroups = [
  "ordering",
  "maintenance",
  "announcement",
  "home",
  "features",
  "support",
  "android",
  "delivery",
  "money",
  "flags",
  "speed",
  "rush",
  "customers",
  "limits",
  "quality",
  "rules",
  "riders",
  "care",
] as const;

async function settingColumns(group: string): Promise<Column[]> {
  const t = await panelWords();
  const specs = {
    ...settingSpecs(t, {
      support: { whatsapp: null, phone: null, email: null, hours: null },
      android: { code: 0, name: "", url: "" },
    }),
    ...teamSpecs(t, { areas: await areaOptions() }),
  } as Record<string, Parameters<typeof columnOf>[0][]>;
  return (specs[group] ?? []).flatMap((spec) => {
    const column = columnOf(spec);
    return column ? [{ ...column, hint: spec.label }] : [];
  });
}

export const tools: Tool[] = [
  {
    declaration: {
      name: "now",
      description:
        "How things stand this minute: today's sales and orders, what waits for the team, late orders, chats, follow-ups.",
    },
    run: (_, { veil, desks }) => readNow(desks, veil),
  },
  {
    declaration: {
      name: "find",
      description:
        "Finds a dukan, distributor, person, order, product, brand, area or lead by its name or number.",
      parameters: object({ search: text("A name, a phone_n, or an order number") }, ["search"]),
    },
    run: (args, { veil }) => find(args.need("search"), veil),
  },
  {
    declaration: {
      name: "open_record",
      description:
        "Everything about one record (shop_1, person_2, order_3…): its numbers, what is in its fields now, and which fields can be changed.",
      parameters: object({ ref: text("Its short name") }, ["ref"]),
    },
    run: (args, { veil }) => readRecord(args.need("ref"), veil),
  },
  {
    declaration: {
      name: "list",
      description: `Rows of one kind, with counts. Views: ${Object.entries(listViews)
        .map(([name, views]) => `${name}: ${views.join("|")}`)
        .join("; ")}.`,
      parameters: object(
        {
          what: pick(
            listNames,
            "shelf: the products of one dukan or distributor (about). scores: how well dukans serve. activity: who changed what in the panel.",
          ),
          view: text("One of the views of this list; leave out for all"),
          search: text("Only rows with this in the name or number"),
          about: text(
            "Only what belongs to this record: shop_n, org_n, person_n, area_n, category_n or brand_n",
          ),
          sort: text("shops: new|sales|name. scores: worst|best"),
          page,
        },
        ["what"],
      ),
    },
    run: (args, { veil }) =>
      readList(
        {
          what: oneOf(listNames, args.need("what")),
          view: args.text("view"),
          search: args.text("search"),
          about: args.text("about"),
          sort: args.text("sort"),
          page: args.page(),
          period: args.period(),
        },
        veil,
      ),
  },
  {
    declaration: {
      name: "report",
      description:
        "Numbers of a stretch of days beside the same number of days before. sales: orders, areas, categories, best products, best dukans. customers: who comes back. money: commission and what each dukan owes. crm: leads and calls. customer_care: chats and colleagues. automatic: what the rules did.",
      parameters: object(
        {
          part: pick(reportParts, "Which report"),
          ...days,
          area: text("Only one area: area_n (sales and customers)"),
        },
        ["part"],
      ),
    },
    run: (args, { veil }) =>
      readReport(oneOf(reportParts, args.need("part")), args.period(), args.text("area"), veil),
  },
  {
    declaration: {
      name: "settings",
      description:
        "What one group of settings says now, and its fields. ordering: app takes orders, hours. maintenance. announcement: the line on top of the app. home: parts of the home screen. features: switches of the app. support: TezDukan's own contact. android: app version. delivery: usual fees, who decides. money: usual commission. flags. speed: minutes each step may take. rush: extra fee in rain or Ramzan. customers: who counts as new or gone quiet. limits: order limits. quality: dukan scores. rules: automatic coupons and calls. riders. care: customer care.",
      parameters: object({ group: pick(settingGroups, "The group") }, ["group"]),
    },
    run: async (args, { veil }) => {
      const group = oneOf(settingGroups, args.need("group"));
      const [columns, rows, flags] = await Promise.all([
        settingColumns(group),
        getSettings(),
        group === "flags" ? getFlags() : null,
      ]);
      const row = rows[group];
      const value: Record<string, unknown> = flags ?? row?.value ?? {};
      if (!flags && !row) return { error: "not for this person's desk" };
      const now: Record<string, unknown> = {};
      for (const column of columns) {
        now[nameOf(column)] =
          typeof column.kind === "object" && "refs" in column.kind
            ? await areaNames(value[column.column], veil)
            : fromColumn(column, value[column.column]);
      }
      return {
        group,
        now,
        may_change: flags ? true : row?.can_edit,
        can_change: columns.map(describeColumn),
      };
    },
  },
  {
    declaration: {
      name: "change_setting",
      description:
        "Prepares a change of settings. Look at them with settings first. Put everything of one group in one call. Texts have _en (English), _ur (Urdu script) and _rl (Roman Urdu): fill all three.",
      parameters: object(
        {
          group: pick(settingGroups, "The group"),
          changes: fieldsList("Fields by the names settings gives, with their new values"),
          at: later,
        },
        ["group", "changes"],
      ),
    },
    run: async (args, turn) => {
      const group = oneOf(settingGroups, args.need("group"));
      const rows = readChanges(await settingColumns(group), args.changes("changes"), turn.veil);
      const patch = rows.get("setting") ?? {};
      const changes: Prepared[] =
        group === "flags"
          ? Object.entries(patch).map(([key, enabled]) => ({
              kind: "flag",
              target: { key },
              patch: { enabled },
            }))
          : [{ kind: "setting", target: { key: group }, patch }];
      return propose(changes, args.later(), turn);
    },
  },
  {
    declaration: {
      name: "change_record",
      description:
        "Prepares a change of one record: a dukan's fees or commission, a price, a product, an area, a coupon, a lead… Open the record first to see its fields. Status, blocking and orders go through set_status.",
      parameters: object(
        {
          ref: text("Its short name"),
          changes: fieldsList("Fields by the names open_record gives, with their new values"),
          at: later,
        },
        ["ref", "changes"],
      ),
    },
    run: async (args, turn) => {
      const { kind, id } = turn.veil.find(args.need("ref"));
      const columns = changeable[kind]?.filter((column) => !column.adding);
      if (!columns) throw new BadValue("this one is changed on its page: use open_page");
      const rows = readChanges(columns, args.changes("changes"), turn.veil);
      return propose(
        [...rows].map(([entity, patch]) => ({ kind: "entity", target: { entity, id }, patch })),
        args.later(),
        turn,
      );
    },
  },
  {
    declaration: {
      name: "add_record",
      description: `Prepares something new. ${addable
        .map((kind) => `${kind}: ${(changeable[kind] ?? []).map(describeColumn).join(", ")}`)
        .join(". ")}. A task is a follow-up and belongs to one of lead, person, shop or org.`,
      parameters: object(
        {
          kind: pick(addable, "What to add"),
          values: fieldsList("Its fields"),
          at: later,
        },
        ["kind", "values"],
      ),
    },
    run: async (args, turn) => {
      const kind = oneOf(addable, args.need("kind"));
      const columns = changeable[kind] ?? [];
      const rows = readChanges(columns, args.changes("values"), turn.veil);
      const patch = rows.get(kind) ?? {};
      const missing = columns.filter(
        (column) => column.must && (patch[column.column] ?? null) === null,
      );
      if (missing.length > 0) {
        throw new BadValue(`still missing: ${missing.map(nameOf).join(", ")}. Ask for it`);
      }
      return propose(
        [{ kind: "entity", target: { entity: kind, id: null }, patch }],
        args.later(),
        turn,
      );
    },
  },
  {
    declaration: {
      name: "set_status",
      description:
        "Prepares a yes or no. shop or org: approved (also: open again), suspended, rejected. person: blocked, unblocked. order: one of can_become from open_record. Everything but a yes needs a reason; ask for it when the person gave none.",
      parameters: object(
        {
          ref: text("shop_n, org_n, person_n or order_n"),
          status: text("The new status"),
          reason: text("Why, in the person's words"),
        },
        ["ref", "status"],
      ),
    },
    run: async (args, turn) => {
      const { kind, id } = turn.veil.find(args.need("ref"), "shop", "org", "person", "order");
      const status = args.need("status").toLowerCase();
      const reason = turn.veil.show(args.text("reason") ?? "") || null;
      if (kind === "person") {
        if (status !== "blocked" && status !== "unblocked") {
          throw new BadValue("status: blocked or unblocked");
        }
        const blocked = status === "blocked";
        return propose([{ kind: "block", target: { id }, patch: { blocked, reason } }], null, turn);
      }
      if (kind === "order") {
        const order = orderOf(id);
        // "Cancel it" has two names: one before the dukan said yes, one after.
        const stops = status === "cancelled" || status === "rejected";
        const now = stops ? (await getOrder(order.kind, order.id))?.status : undefined;
        const step = (now && stopStep(order.kind, now)) ?? status;
        return propose(
          [
            {
              kind: "order",
              target: { kind: order.kind, id: order.id },
              patch: { status: step, reason },
            },
          ],
          null,
          turn,
        );
      }
      if (!["approved", "suspended", "rejected"].includes(status)) {
        throw new BadValue("status: approved, suspended or rejected");
      }
      if (status !== "approved" && !reason) throw new BadValue("a reason is needed: ask for it");
      return propose(
        [{ kind: "status", target: { entity: kind, id }, patch: { status, reason } }],
        null,
        turn,
      );
    },
  },
  {
    declaration: {
      name: "send_message",
      description:
        "Prepares a notification to phones. Write it short, warm and in the language of the person who asks unless they say otherwise. To groups of customers (quiet, best…) messages go from the CRM page: use open_page customerGroups.",
      parameters: object(
        {
          audience: pick(
            ["customers", "dukandars", "distributors", "everyone", "one"],
            "Who gets it; one: a single person",
          ),
          person: text("person_n, only for one"),
          title: text("At most 80 letters"),
          body: text("At most 300 letters"),
          link: text("A place in the app a tap opens, like / or /shops or /orders"),
          at: later,
        },
        ["audience", "title", "body"],
      ),
    },
    run: async (args, turn) => {
      const audience = args.need("audience");
      const person = audience === "one" ? turn.veil.find(args.need("person"), "person") : null;
      const phone = person ? ((await getPerson(person.id))?.phone ?? null) : null;
      if (person && !phone) throw new BadValue("this person has no number");
      return propose(
        [
          {
            kind: "broadcast",
            target: {},
            patch: {
              audience,
              title: turn.veil.show(args.need("title")),
              body: turn.veil.show(args.need("body")),
              link: args.text("link") ?? null,
              ...(phone ? { phone } : null),
            },
          },
        ],
        args.later(),
        turn,
      );
    },
  },
  {
    declaration: {
      name: "find_words",
      description:
        "Finds a text of the app (a button, a title, a sentence) in English, Urdu or Roman Urdu, and its key.",
      parameters: object({ search: text("Words of the text as the app shows them") }, ["search"]),
    },
    run: async (args) => {
      const { texts } = await getContent();
      const found = await findWords(
        { query: args.need("search"), changed: false, part: null },
        texts,
        1,
      );
      return {
        total: found.total,
        rows: found.rows.slice(0, 8).map((word) => ({
          key: word.key,
          ...Object.fromEntries(
            contentLocales.map((locale) => [
              locale,
              word.texts[locale].own ?? word.texts[locale].original,
            ]),
          ),
        })),
      };
    },
  },
  {
    declaration: {
      name: "change_words",
      description:
        "Prepares other words for a text of the app, by the key from find_words. Keep everything in {brackets} as it is. An empty text brings the original back.",
      parameters: object(
        {
          key: text("The key"),
          texts: {
            type: "ARRAY",
            description: "One for each language that changes",
            items: object(
              { field: pick(contentLocales, "The language"), value: { type: "STRING" } },
              ["field", "value"],
            ),
          },
        },
        ["key", "texts"],
      ),
    },
    run: async (args, turn) => {
      const key = args.need("key");
      const changes: Prepared[] = [];
      for (const { field, value } of args.changes("texts")) {
        const locale = contentLocales.find((item) => item === field);
        if (!locale) throw new BadValue(`language: one of ${contentLocales.join(", ")}`);
        const wrong = await wrongWords(locale, key, value);
        if (wrong === "missing") throw new BadValue("no text has this key: use find_words");
        if (wrong) throw new BadValue(`${locale}: ${wrong.replaceAll("_", " ")}`);
        changes.push({ kind: "text", target: { locale, key }, patch: { value } });
      }
      return propose(changes, null, turn);
    },
  },
];

/** A button to a page or a record. Its list of places depends on the desks. */
export const openPage = (places: Place[]): Tool => ({
  declaration: {
    name: "open_page",
    description:
      "Shows a button that opens a page of the panel or a record. For everything you cannot do yourself (photos, map, team, PIN, a dukan's book, files, uploads) and when seeing it is better than reading it.",
    parameters: object({
      page: pick(
        places.map((place) => place.id),
        "A page",
      ),
      ref: text("Or a record by its short name"),
    }),
  },
  run: async (args, turn) => {
    const ref = args.text("ref");
    if (ref) {
      const { kind, id } = turn.veil.find(ref);
      const href = recordHref(kind, id);
      if (!href) throw new BadValue("this one has no page of its own");
      if (!turn.links.some((link) => link.href === href)) turn.links.push({ href, ref });
      return { button_shown: true };
    }
    const place = places.find((item) => item.id === args.need("page"));
    if (!place) throw new BadValue("no such page for this person");
    if (!turn.links.some((link) => link.href === place.href)) {
      turn.links.push({ href: place.href, place });
    }
    return { button_shown: true };
  },
});
