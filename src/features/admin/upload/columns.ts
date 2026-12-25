import { parseRupees } from "@/lib/money";
import type { Table } from "./table";

/** What can come as a file: products for the master list, leads for the pipeline. */
export const uploadKinds = ["product", "lead"] as const;
export type UploadKind = (typeof uploadKinds)[number];

/** Rows in one file, and in one question to the database. */
export const MOST_ROWS = 5000;
export const PART = 200;

type Read = "text" | "rupees" | "count" | "amount" | "yes" | "code" | "choice" | "tags";
type Field = {
  id: string;
  read: Read;
  /** The database finds it by its name (a brand, a category, an area). */
  byName?: true;
  /** What people write above such a column, besides its name in the panel. */
  heads: readonly string[];
};

const fields: Record<UploadKind, readonly Field[]> = {
  product: [
    {
      id: "name",
      read: "text",
      heads: ["name", "product", "product name", "item", "item name", "title", "naam", "نام"],
    },
    { id: "name_ur", read: "text", heads: ["name in urdu", "urdu name", "urdu", "اردو نام"] },
    {
      id: "pack_size_label",
      read: "text",
      heads: ["pack size", "pack", "size", "packing", "weight", "وزن"],
    },
    { id: "brand", read: "text", byName: true, heads: ["brand", "brand name", "برانڈ"] },
    {
      id: "category",
      read: "text",
      byName: true,
      heads: ["category", "category name", "group", "section", "aisle", "قسم"],
    },
    {
      id: "barcode",
      read: "code",
      heads: ["barcode", "bar code", "ean", "ean13", "upc", "gtin", "بارکوڈ"],
    },
    { id: "sku", read: "text", heads: ["sku", "item code", "product code", "code"] },
    {
      id: "mrp_paisa",
      read: "rupees",
      heads: ["printed price", "mrp", "price", "retail price", "rate", "rp", "قیمت"],
    },
    {
      id: "units_per_carton",
      read: "count",
      heads: ["pieces in a carton", "units per carton", "carton size", "per carton", "carton"],
    },
    {
      id: "net_quantity",
      read: "amount",
      heads: ["net quantity", "net weight", "weight or quantity"],
    },
    { id: "net_unit", read: "choice", heads: ["unit", "net unit", "uom"] },
    { id: "description", read: "text", heads: ["about it", "description", "details", "about"] },
    {
      id: "is_active",
      read: "yes",
      heads: ["shown in the app", "shown", "active", "on", "available"],
    },
  ],
  lead: [
    {
      id: "name",
      read: "text",
      heads: [
        "name",
        "dukan",
        "dukan name",
        "shop",
        "shop name",
        "store",
        "store name",
        "business",
        "naam",
        "دکان",
        "نام",
      ],
    },
    { id: "kind", read: "choice", heads: ["type", "kind"] },
    {
      id: "contact_name",
      read: "text",
      heads: ["person", "person to talk to", "contact", "contact name", "owner", "owner name"],
    },
    {
      id: "phone",
      read: "text",
      heads: [
        "phone",
        "phone number",
        "mobile",
        "mobile number",
        "number",
        "cell",
        "contact number",
        "فون",
      ],
    },
    { id: "whatsapp", read: "text", heads: ["whatsapp", "whatsapp number"] },
    { id: "area", read: "text", byName: true, heads: ["area", "zone", "town", "city", "علاقہ"] },
    { id: "address", read: "text", heads: ["address", "location", "پتہ"] },
    { id: "source", read: "choice", heads: ["came from", "source", "lead source"] },
    {
      id: "expected_monthly_paisa",
      read: "rupees",
      heads: ["expected a month", "expected sales a month", "expected", "monthly sales"],
    },
    { id: "tags", read: "tags", heads: ["tags", "tag", "labels"] },
    { id: "note", read: "text", heads: ["note", "notes", "remarks", "comment"] },
  ],
};

export const fieldsOf = (kind: UploadKind): readonly Field[] => fields[kind];

const choices: Record<string, Record<string, readonly string[]>> = {
  net_unit: {
    g: ["g", "gm", "gms", "gram", "grams"],
    kg: ["kg", "kgs", "kilo", "kilos", "kilogram"],
    ml: ["ml", "millilitre", "milliliter"],
    l: ["l", "lt", "ltr", "litre", "liter", "litres", "liters"],
    pc: ["pc", "pcs", "piece", "pieces", "nos"],
  },
  kind: {
    dukan: ["dukan", "dukaan", "shop", "store", "kiryana", "karyana", "retailer", "دکان"],
    distributor: ["distributor", "wholesaler", "wholesale", "company", "supplier"],
  },
  source: {
    field_visit: ["field visit", "visit", "our visit"],
    referral: ["referral", "someone told them", "reference"],
    whatsapp: ["whatsapp"],
    facebook: ["facebook", "fb"],
    call: ["call", "they called", "phone"],
    app: ["app", "signed up in the app"],
    booker: ["booker", "an order booker", "order booker"],
    other: ["other", "something else"],
  },
};

/** Small letters, no signs, no "(Rs)": "Printed price (Rs)" and "PRINTED PRICE" are one. */
export const plainWords = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\((?:rs|pkr|mrp)\.?\)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Which field each column of the file is, by the words above it. Null: left out. */
export function guessColumns(
  kind: UploadKind,
  heads: readonly string[],
  /** The names of the fields as the panel shows them today (the owner can change words). */
  shown: Record<string, string> = {},
): (string | null)[] {
  const taken = new Set<string>();
  const wanted = heads.map(plainWords);
  const picks: (string | null)[] = heads.map(() => null);
  const known = fields[kind].map((field) => ({
    id: field.id,
    words: new Set(
      [...field.heads, ...(shown[field.id] ? [shown[field.id] ?? ""] : [])].map(plainWords),
    ),
  }));
  wanted.forEach((head, column) => {
    const field = known.find((item) => !taken.has(item.id) && item.words.has(head));
    if (!field || head === "") return;
    taken.add(field.id);
    picks[column] = field.id;
  });
  return picks;
}

export type RowValue = string | number | boolean | string[];
export type UploadRow = {
  /** The number of the row in the sheet, so people find it there. */
  n: number;
  patch: Record<string, RowValue>;
  brand?: string;
  category?: string;
  area?: string;
};
export type RowProblem =
  | { n: number; name: string | null; why: "value"; field: string; value: string }
  | { n: number; name: string | null; why: "name" }
  | { n: number; name: string | null; why: "twice"; first: number };

const no = ["no", "n", "0", "false", "off", "hidden", "nahi", "نہیں"];
const yes = ["yes", "y", "1", "true", "on", "shown", "haan", "han", "ہاں"];

function readValue(field: Field, text: string): RowValue | null {
  switch (field.read) {
    case "text":
      return text;
    case "rupees":
      return parseRupees(text.replace(/^(?:pkr|₨)\s*/i, "").replace(/\s*\/-$/, ""));
    case "count": {
      const count = Number(text.replaceAll(",", ""));
      return Number.isInteger(count) && count >= 1 && count <= 10_000 ? count : null;
    }
    case "amount": {
      const amount = Number(text.replaceAll(",", ""));
      return Number.isFinite(amount) && amount > 0 && amount < 1e8 ? amount : null;
    }
    case "code": {
      const code = text.replace(/[\s-]/g, "");
      return /^\d{8,14}$/.test(code) ? code : null;
    }
    case "yes": {
      const word = plainWords(text);
      return yes.includes(word) ? true : no.includes(word) ? false : null;
    }
    case "tags": {
      const tags = text.split(/[,;|]/).map((tag) => tag.trim());
      return tags.filter((tag) => tag !== "").slice(0, 12);
    }
    case "choice": {
      const word = plainWords(text);
      const found = Object.entries(choices[field.id] ?? {}).find(
        ([value, words]) => value === word || words.some((item) => plainWords(item) === word),
      );
      return found?.[0] ?? null;
    }
  }
}

/** Excel shows a long barcode as 8.96E+12, and a CSV keeps only that: the number is gone. */
const isShortened = (text: string): boolean => /^\d(?:[.,]\d+)?E\+?\d+$/i.test(text);

/** Two rows about the same thing: by barcode, by code, by phone, or by name. */
function sameKey(kind: UploadKind, row: UploadRow): string {
  const { barcode, sku, phone, name, pack_size_label: pack } = row.patch;
  if (kind === "lead") {
    const digits = typeof phone === "string" ? phone.replace(/\D/g, "").slice(-10) : "";
    return digits.length === 10
      ? `phone ${digits}`
      : `name ${plainWords(String(name))} ${plainWords(row.area ?? "")}`;
  }
  if (barcode) return `barcode ${String(barcode)}`;
  if (sku) return `sku ${String(sku).toLowerCase()}`;
  return `name ${String(name).toLowerCase()} ${String(pack ?? "").toLowerCase()}`;
}

/** The rows of a sheet as the database wants them, and the ones that cannot go there. */
export function toRows(kind: UploadKind, table: Table, picks: readonly (string | null)[]) {
  const head = headRow(table);
  const rows: UploadRow[] = [];
  const problems: RowProblem[] = [];
  const seen = new Map<string, number>();
  let shortened = 0;
  table.forEach((cells, at) => {
    if (at <= head || cells.every((cell) => cell === "")) return;
    const n = at + 1;
    const row: UploadRow = { n, patch: {} };
    let wrong: { field: string; value: string } | null = null;
    picks.forEach((id, column) => {
      const field = fields[kind].find((item) => item.id === id);
      const text = cells[column] ?? "";
      // An empty box says nothing: what TezDukan has stays.
      if (!field || text === "") return;
      if (field.read === "code" && isShortened(text)) {
        shortened += 1;
        return;
      }
      if (field.byName) {
        row[field.id as "brand" | "category" | "area"] = text.slice(0, 160);
        return;
      }
      const value = readValue(field, text);
      if (value === null) wrong ??= { field: field.id, value: text.slice(0, 80) };
      else row.patch[field.id] = value;
    });
    const name = typeof row.patch.name === "string" ? row.patch.name : null;
    if (wrong) {
      problems.push({ n, name, why: "value", ...(wrong as { field: string; value: string }) });
      return;
    }
    if (!name) {
      problems.push({ n, name, why: "name" });
      return;
    }
    const key = sameKey(kind, row);
    const first = seen.get(key);
    if (first !== undefined) {
      problems.push({ n, name, why: "twice", first });
      return;
    }
    seen.set(key, n);
    rows.push(row);
  });
  return { rows, problems, shortened };
}

/** The first row with something in it holds the names of the columns. */
export const headRow = (table: Table): number =>
  Math.max(
    0,
    table.findIndex((cells) => cells.filter((cell) => cell !== "").length > 0),
  );

/** Rows under the heads that hold something. */
export const countRows = (table: Table): number =>
  table.filter((cells, at) => at > headRow(table) && cells.some((cell) => cell !== "")).length;
