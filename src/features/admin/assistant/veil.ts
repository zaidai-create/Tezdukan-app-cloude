import { z } from "zod";
import { formatPkMobile, normalizePkMobile } from "@/lib/phone";

/**
 * What leaves for the AI company is never a customer's name, number or address. People are
 * "person_3" there and numbers "phone_1"; the real words are put back here, on the way to the
 * screen. Every other record gets a short name too ("shop_2"), so the model can point at things
 * without ids, and only at things this person was shown.
 */
export const refKinds = [
  "shop",
  "org",
  "person",
  "order",
  "product",
  "category",
  "brand",
  "area",
  "lead",
  "task",
  "rider",
  "coupon",
  "banner",
  "scheme",
  "review",
  "chat",
  "item",
  "orgitem",
  "topic",
  "question",
  "reply",
] as const;
export type RefKind = (typeof refKinds)[number];
/** Kept back because of what they are, not because they are a record. */
type SecretKind = "phone" | "email" | "number";

/** Older ones are forgotten first; the model can look them up again. */
const MOST = 400;
const token = /^[a-z]+_\d{1,5}$/;
/** What the conversation knows so far; it travels with the browser, which shows all of it anyway. */
const known = (longest: number) =>
  z
    .record(z.string().regex(token), z.string().max(longest))
    .refine((all) => Object.keys(all).length <= MOST);
export const memoSchema = z.object({ ids: known(60), names: known(300) });
export type Memo = z.infer<typeof memoSchema>;
export const emptyMemo: Memo = { ids: {}, names: {} };

const patterns: [SecretKind, RegExp][] = [
  ["email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  // CNIC: 41303-1234567-1, or the 13 digits of one. Barcodes here begin with 8, 9 or 0.
  ["number", /(?<!\d)[1-7]\d{4}-?\d{7}-?\d(?!\d)/g],
  // Mobiles the way people type them, then landlines and other numbers with a country's code.
  ["phone", /(?<!\d)(?:(?:\+?92|0092|0)[\s-]?)?3\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g],
  ["phone", /(?<!\d)0\d{2}[\s-]?\d{7,8}(?!\d)/g],
  ["phone", /\+\d(?:[\s-]?\d){8,13}(?!\d)/g],
];

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isKind = (value: string): value is RefKind => (refKinds as readonly string[]).includes(value);

export class UnknownRef extends Error {}

export class Veil {
  private readonly ids: Map<string, string>;
  private readonly names: Map<string, string>;
  private readonly byId = new Map<string, string>();
  private readonly bySecret = new Map<string, string>();
  private readonly last = new Map<string, number>();

  constructor(memo: Memo = emptyMemo) {
    this.ids = new Map(Object.entries(memo.ids));
    this.names = new Map(Object.entries(memo.names));
    for (const [ref, id] of this.ids) this.byId.set(`${kindOf(ref)}:${id}`, ref);
    for (const [ref, name] of this.names) {
      if (!this.ids.has(ref)) this.bySecret.set(`${kindOf(ref)}:${name}`, ref);
    }
    for (const ref of [...this.ids.keys(), ...this.names.keys()]) {
      const number = Number(ref.slice(ref.indexOf("_") + 1));
      this.last.set(kindOf(ref), Math.max(this.last.get(kindOf(ref)) ?? 0, number));
    }
  }

  private next(kind: string): string {
    const number = (this.last.get(kind) ?? 0) + 1;
    this.last.set(kind, number);
    return `${kind}_${number}`;
  }

  /** The short name of a record. `name` is what the screen shows for it. */
  ref(kind: RefKind, id: string, name?: string | null): string {
    const known = this.byId.get(`${kind}:${id}`);
    const ref = known ?? this.next(kind);
    if (!known) {
      this.ids.set(ref, id);
      this.byId.set(`${kind}:${id}`, ref);
    }
    if (name) this.names.set(ref, name);
    return ref;
  }

  /** A person: the screen gets the name (or the number when there is none), the model the ref. */
  person(id: string, name: string | null | undefined, phone?: string | null): string {
    const shown = name || phone || null;
    return this.ref("person", id, shown && formatPkMobile(shown));
  }

  /** The record behind a short name. Throws when it is not one of ours, or of another kind. */
  find(ref: string, ...kinds: RefKind[]): { kind: RefKind; id: string } {
    const clean = ref.replace(/^\[|\]$/g, "").trim();
    const kind = kindOf(clean);
    const id = this.ids.get(clean);
    if (!id || !isKind(kind) || (kinds.length > 0 && !kinds.includes(kind))) {
      throw new UnknownRef(
        id ? `${clean} is not a ${kinds.join(" or ")}` : `${clean} is not known: look it up first`,
      );
    }
    return { kind, id };
  }

  /** The name of a record by its id, when this conversation has come across it. */
  nameOfId(id: unknown): string | null {
    for (const [ref, known] of this.ids) if (known === id) return this.names.get(ref) ?? null;
    return null;
  }

  nameOf(ref: string): string | null {
    return this.names.get(ref) ?? null;
  }

  private secret(kind: SecretKind, text: string): string {
    const phone = kind === "phone" ? normalizePkMobile(text) : null;
    const value = phone ? formatPkMobile(phone) : text.trim();
    const known = this.bySecret.get(`${kind}:${value}`);
    if (known) return known;
    const ref = this.next(kind);
    this.names.set(ref, value);
    this.bySecret.set(`${kind}:${value}`, ref);
    return ref;
  }

  /** Something that is a number for calling, however it is written. */
  phone(value: string | null): string | null {
    return value ? this.secret("phone", value) : null;
  }

  /** Text on its way out: numbers, emails and the names of people we know become short names. */
  hide(text: string): string {
    let out = text;
    for (const [kind, pattern] of patterns) {
      out = out.replace(pattern, (found) => this.secret(kind, found));
    }
    const people = [...this.names]
      .filter(([ref, name]) => personal.has(kindOf(ref)) && /\p{L}{2}/u.test(name))
      .sort((a, b) => b[1].length - a[1].length);
    for (const [ref, name] of people) {
      const whole = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(name)}(?![\\p{L}\\p{N}_])`, "giu");
      out = out.replace(whole, ref);
    }
    return out;
  }

  /** Everything on its way out, however deep it is packed. */
  hideAll(value: unknown): unknown {
    if (typeof value === "string") return this.hide(value);
    if (Array.isArray(value)) return value.map((item) => this.hideAll(item));
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([name, item]) => [name, this.hideAll(item)]),
      );
    }
    return value;
  }

  /** Text on its way to the screen (or into a search or a change): the real words again. */
  show(text: string): string {
    return text.replace(/\[?\b([a-z]+_\d{1,5})\b\]?/g, (found, ref: string) => {
      const name = this.names.get(ref);
      return name ?? found;
    });
  }

  memo(): Memo {
    const recent = <T>(map: Map<string, T>) => Object.fromEntries([...map].slice(-MOST));
    return { ids: recent(this.ids), names: recent(this.names) };
  }
}

/** Kinds whose name is, or may be, a person's. */
const personal = new Set(["person", "rider", "chat"]);
const kindOf = (ref: string) => ref.slice(0, ref.indexOf("_"));
