import { brandThemes } from "@/features/store-design/schemas";
import { homeSectionIds } from "@/lib/platform/schema";
import { leadKinds, leadSources, limitKinds, lostReasons } from "../crm/schemas";
import { type FieldSpec, fromLocalMoment, toLocalMoment, toValue } from "../core/fields";
import type { PatchValue } from "../core/types";
import { shopKinds, shopTiers } from "../shops/fields";
import { type RefKind, UnknownRef, type Veil } from "./veil";

/**
 * What Tez may change, column by column, in the words the model uses: rupees and not paisa,
 * percent, kilometres, and short names in place of ids. Whatever is not in here (photos, map
 * pins, people's names, tax numbers) it cannot change, and the database checks everything again.
 */
type Kind =
  | "text"
  | "rupees"
  | "percent"
  | "number"
  | "km"
  | "switch"
  | "moment"
  | "time"
  | "phone"
  | "words"
  | "sections"
  | "place"
  | { one: readonly string[] }
  | { ref: RefKind }
  | { refs: RefKind };

export type Column = {
  /** As the database calls it. */
  column: string;
  kind: Kind;
  entity: string;
  /** Asked only while something is added. */
  adding?: boolean;
  must?: boolean;
  hint?: string;
};

const suffixes: [RegExp, string][] = [
  [/_paisa$/, "_rupees"],
  [/_bps$/, "_percent"],
  [/_ids$/, "s"],
  [/_id$/, ""],
];

/** What the model calls a column. */
export function nameOf({ column, kind }: Pick<Column, "column" | "kind">): string {
  if (kind === "km") return column.replace(/_m$/, "_km");
  for (const [pattern, word] of suffixes) {
    if (pattern.test(column)) return column.replace(pattern, word);
  }
  return column;
}

type Short = [column: string, kind: Kind, hint?: string];
const of = (entity: string, columns: Short[], more: Partial<Column> = {}): Column[] =>
  columns.map(([column, kind, hint]) => ({ entity, column, kind, hint, ...more }));

const words: Short[] = [
  ["name", "text"],
  ["name_ur", "text", "Urdu script"],
];
const area = { ref: "area" } as const;
const fees: Short[] = [
  ["delivery_fee_paisa", "rupees"],
  ["free_delivery_above_paisa", "rupees"],
  ["min_order_paisa", "rupees"],
  ["eta_minutes", "number"],
];
const span: Short[] = [
  ["starts_at", "moment"],
  ["ends_at", "moment", "empty: no end"],
];

/** Which columns of a record Tez can change. A dukan is three rows in the database. */
export const changeable: Partial<Record<RefKind, Column[]>> = {
  shop: [
    ...of("shop", [
      ["name", "text"],
      ["kind", { one: shopKinds }],
      ["phone", "phone"],
      ["whatsapp", "phone"],
      ["area_id", area],
      ["description", "text"],
      ["tier", { one: shopTiers }],
    ]),
    ...of("storefront", [
      ["is_live", "switch", "open for online orders"],
      ["tagline", "text"],
      ["announcement", "text"],
      ["theme", { one: brandThemes }],
      ["delivery_radius_m", "km"],
      ["serves_all_city", "switch"],
      ["accept_orders_when_closed", "switch"],
    ]),
    ...of("terms", [
      ...fees.map(([column, kind]): Short => [column, kind, "empty: the usual one"]),
      ["commission_bps", "percent", "empty: the usual one"],
      ["is_featured", "switch"],
      ["note", "text"],
    ]),
  ],
  org: of("org", [
    ["name", "text"],
    ["phone", "phone"],
    ["area_id", area],
    ["description", "text"],
    ["min_order_paisa", "rupees"],
    ["delivery_fee_paisa", "rupees"],
    ["free_delivery_above_paisa", "rupees"],
    ["served_area_ids", { refs: "area" }, "empty: everywhere"],
  ]),
  person: of("person_limits", [
    ["limits", { one: limitKinds }, "own needs one of the next two"],
    ["order_paisa", "rupees", "largest order"],
    ["open_orders", "number", "orders at one time"],
  ]),
  product: [
    ...of("product", [["name", "text"]], { must: true }),
    ...of("product", [
      ["name_ur", "text", "Urdu script"],
      ["brand_id", { ref: "brand" }],
    ]),
    ...of("product", [["category_id", { ref: "category" }]], { must: true }),
    ...of("product", [
      ["pack_size_label", "text", "like 950 g"],
      ["mrp_paisa", "rupees"],
      ["units_per_carton", "number"],
      ["barcode", "text"],
      ["description", "text"],
      ["is_active", "switch"],
    ]),
  ],
  category: of("category", [
    ...words,
    ["parent_id", { ref: "category" }],
    ["sort_order", "number"],
    ["is_active", "switch"],
  ]),
  brand: of("brand", [
    ...words,
    ["manufacturer", "text"],
    ["sort_order", "number"],
    ["is_active", "switch"],
  ]),
  area: of("area", [
    ...words,
    ...fees.map(([column, kind]): Short => [column, kind, "empty: the usual one"]),
    ["delivery_paused", "switch"],
    ["pause_reason", "text"],
    ["is_active", "switch"],
  ]),
  coupon: [
    ...of(
      "coupon",
      [
        ["code", "text", "capitals and digits, 3 to 20"],
        ["kind", { one: ["percent", "amount", "free_delivery"] }],
      ],
      { adding: true, must: true },
    ),
    ...of("coupon", [
      ["title", "text"],
      ["title_ur", "text", "Urdu script"],
      ["percent", "number"],
      ["amount_paisa", "rupees"],
      ["max_discount_paisa", "rupees"],
      ["min_order_paisa", "rupees"],
      ["total_limit", "number"],
      ["per_person_limit", "number"],
      ["first_order_only", "switch"],
      ["paid_by", { one: ["platform", "dukan"] }],
      ["shop_ids", { refs: "shop" }, "empty: every dukan"],
      ["area_ids", { refs: "area" }, "empty: everywhere"],
      ["is_listed", "switch", "shown to everybody in the app"],
      ["is_active", "switch"],
      ...span,
    ]),
  ],
  banner: of("banner", [
    ["title", "text"],
    ["title_ur", "text"],
    ["subtitle", "text"],
    ["is_active", "switch"],
    ["sort_order", "number"],
    ...span,
  ]),
  scheme: of("scheme", [
    ["is_active", "switch"],
    ["ends_at", "moment"],
  ]),
  review: of("review", [["is_published", "switch"]]),
  item: of("shop_product", [
    ["selling_price_paisa", "rupees"],
    ["mrp_paisa", "rupees"],
    ["qty_on_hand", "number", "stock"],
    ["is_visible_online", "switch"],
    ["is_active", "switch"],
  ]),
  orgitem: of("org_product", [
    ["trade_price_paisa", "rupees"],
    ["mrp_paisa", "rupees"],
    ["is_active", "switch"],
  ]),
  lead: [
    ...of("lead", [["name", "text", "of the dukan or company"]], { must: true }),
    ...of("lead", [
      ["kind", { one: leadKinds }],
      ["phone", "phone"],
      ["area_id", area],
      ["source", { one: leadSources }],
      ["stage", { one: ["new", "contacted", "visited", "agreed", "lost"] }],
      ["lost_reason", { one: lostReasons }],
      ["expected_monthly_paisa", "rupees"],
      ["assigned_to", { ref: "person" }, "a colleague"],
      ["tags", "words"],
      ["note", "text"],
      ["is_active", "switch"],
    ]),
  ],
  task: [
    ...of(
      "task",
      [
        ["lead_id", { ref: "lead" }],
        ["person_id", { ref: "person" }],
        ["shop_id", { ref: "shop" }],
        ["org_id", { ref: "org" }],
      ],
      { adding: true },
    ),
    ...of("task", [
      ["kind", { one: ["call", "whatsapp", "visit", "other"] }],
      ["title", "text", "what to do"],
      ["due_at", "moment"],
      ["assigned_to", { ref: "person" }, "a colleague"],
      ["is_active", "switch"],
    ]),
  ],
  rider: of("rider", [
    ["phone", "phone"],
    ["vehicle", { one: ["bike", "cycle", "car", "foot"] }],
    ["plate", "text"],
    ["area_id", area],
    ["pay_paisa", "rupees", "per delivery; empty: the usual one"],
    ["is_active", "switch"],
  ]),
};

/**
 * What can be added from a sentence. A banner needs a photo, a dukan or an area a pin on the
 * map, and a rider a person's name, which is not for the AI company: those have their pages.
 */
export const addable = [
  "product",
  "category",
  "brand",
  "coupon",
  "lead",
  "task",
] as const satisfies readonly RefKind[];
export type Addable = (typeof addable)[number];

const say = (kind: Kind): string => {
  if (typeof kind === "string") {
    return {
      text: "",
      rupees: "",
      percent: "",
      km: "",
      number: "",
      switch: "true or false",
      moment: "YYYY-MM-DDTHH:MM",
      time: "HH:MM",
      phone: "phone",
      words: "words with commas between",
      sections: "all parts in order, a minus before hidden ones",
      place: "a place in the app, starting with /",
    }[kind];
  }
  if ("one" in kind) return kind.one.join("|");
  return "ref" in kind ? `${kind.ref}_n` : `${kind.refs}_n, more with commas between`;
};

/** One line for the model: "is_live (true or false; open for online orders)". */
export function describeColumn(column: Column): string {
  const about = [say(column.kind), column.must ? "a must" : "", column.hint ?? ""].filter(Boolean);
  return about.length > 0 ? `${nameOf(column)} (${about.join("; ")})` : nameOf(column);
}

/** Something the model said that cannot be saved; the message goes back to it, not to people. */
export class BadValue extends Error {}

const nothing = /^(|null|none|empty|nil|-)$/i;
const yes = /^(true|yes|on|1|haan)$/i;
const no = /^(false|no|off|0|nahi)$/i;

const numberIn = (value: string) => Number(value.replace(/rs\.?|pkr|%|km|,|\s/gi, ""));

/** A value of the model to what the database keeps. Short names become ids, real words again. */
export function toColumn(column: Pick<Column, "column" | "kind">, said: string, veil: Veil) {
  const { kind } = column;
  const value = said.trim();
  const bad = (why: string): never => {
    throw new BadValue(`${nameOf(column)}: ${why}`);
  };
  if (typeof kind === "object") {
    if ("one" in kind) {
      if (nothing.test(value)) return null;
      const found = kind.one.find((word) => word === value.toLowerCase());
      return found ?? bad(`one of ${kind.one.join(", ")}`);
    }
    if ("ref" in kind) return nothing.test(value) ? null : veil.find(value, kind.ref).id;
    if (nothing.test(value) || value === "[]") return [];
    return value
      .replace(/^\[|\]$/g, "")
      .split(",")
      .map((ref) => veil.find(ref.trim(), kind.refs).id);
  }
  if (kind === "switch") {
    return yes.test(value) ? true : no.test(value) ? false : bad("true or false");
  }
  if (kind === "words") {
    if (nothing.test(value)) return [];
    return value.split(",").map((word) => veil.show(word.trim()));
  }
  if (kind === "sections") return sectionsIn(value) ?? bad("name every part once");
  if (nothing.test(value)) return null;
  switch (kind) {
    case "rupees":
    case "percent":
    case "km":
    case "number": {
      const number = numberIn(value);
      if (!Number.isFinite(number)) return bad("a number");
      const scale = { rupees: 100, percent: 100, km: 1000, number: 1 }[kind];
      return Math.round(number * scale);
    }
    case "moment":
      return fromLocalMoment(value.replace(" ", "T").slice(0, 16)) ?? bad("YYYY-MM-DDTHH:MM");
    case "phone":
    case "time":
    case "place": {
      const spec = {
        phone: { kind: "phone" },
        time: { kind: "time" },
        place: { kind: "link", places: [], none: "" },
      }[kind] as FieldSpec;
      const answer = toValue({ ...spec, name: column.column, label: "" }, veil.show(value));
      return answer.ok ? answer.value : bad(kind === "phone" ? "a mobile number" : say(kind));
    }
    default:
      return veil.show(value);
  }
}

function sectionsIn(value: string): PatchValue | null {
  const parts = value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const ids = parts.map((part) => part.replace(/^-/, ""));
  const known = (homeSectionIds as readonly string[]).every((id) => ids.includes(id));
  if (!known || new Set(ids).size !== homeSectionIds.length) return null;
  return parts.map((part, index) => ({ id: ids[index] ?? "", on: !part.startsWith("-") }));
}

/** What the database holds, as the model reads it. */
export function fromColumn({ kind }: Pick<Column, "kind">, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof kind === "object") return "one" in kind ? value : undefined;
  if (typeof value === "number") {
    const scale = kind === "rupees" || kind === "percent" ? 100 : kind === "km" ? 1000 : 1;
    return value / scale;
  }
  if (kind === "moment") return typeof value === "string" ? toLocalMoment(value) : null;
  if (kind === "sections") {
    return Array.isArray(value)
      ? value.map((part: { id: string; on: boolean }) => (part.on ? part.id : `-${part.id}`))
      : null;
  }
  return value;
}

/** The boxes of the settings pages (settings/groups.ts) in the same words. */
export function columnOf(spec: FieldSpec): Column | null {
  const kind = kindOf(spec);
  return kind && { entity: "setting", column: spec.name, kind, must: spec.required };
}

function kindOf(spec: FieldSpec): Kind | null {
  switch (spec.kind) {
    case "text":
    case "long":
      return "text";
    case "rupees":
    case "switch":
    case "moment":
    case "time":
    case "phone":
    case "sections":
      return spec.kind;
    case "number":
      return spec.scale === 1000 ? "km" : spec.name.endsWith("_bps") ? "percent" : "number";
    case "choice":
      return { one: spec.options.map((option) => option.value) };
    case "chips":
      return "words";
    case "link":
      return "place";
    case "many":
      return { refs: "area" };
    default:
      return null;
  }
}

/**
 * What the model wants changed, sorted by the row it belongs to. Throws a sentence for the model
 * when a name or a value is not right.
 */
export function readChanges(
  columns: readonly Column[],
  said: readonly { field: string; value: string }[],
  veil: Veil,
): Map<string, Record<string, PatchValue>> {
  const rows = new Map<string, Record<string, PatchValue>>();
  if (said.length === 0) throw new BadValue("nothing to change was given");
  for (const { field, value } of said) {
    const column = columns.find((item) => nameOf(item) === field || item.column === field);
    if (!column) {
      throw new BadValue(
        `${field} is not a field here. Fields: ${columns.map(nameOf).join(", ")}. What is missing is changed on its page (open_page)`,
      );
    }
    try {
      const row = rows.get(column.entity) ?? {};
      row[column.column] = toColumn(column, value, veil);
      rows.set(column.entity, row);
    } catch (error) {
      if (error instanceof UnknownRef) throw new BadValue(`${field}: ${error.message}`);
      throw error;
    }
  }
  return rows;
}
