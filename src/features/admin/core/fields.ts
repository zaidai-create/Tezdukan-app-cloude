import { paisaToRupees, parseRupees } from "@/lib/money";
import { formatPkMobileInput, normalizePkMobile } from "@/lib/phone";
import { hoursToLines, linesToHours } from "./hours";
import { dayOf, dayText } from "./period";
import type { PatchValue } from "./types";

/**
 * Edit forms are described as data, so a server page can say "these are the boxes" and one form
 * draws, checks and saves them all. Names are the columns the database knows.
 */
export type Option = { value: string; label: string; hint?: string };

type Common = {
  name: string;
  label: string;
  hint?: string;
  required?: boolean;
  /** Two boxes side by side on a wide sheet. */
  half?: boolean;
  /** Only asked while another box holds one of these ("rupees off" for that kind of coupon). */
  when?: { field: string; is: string[] };
  /** What an empty box means, for a column that is never empty (no smallest order: 0). */
  blank?: string | number;
};

export type FieldSpec = Common &
  (
    | {
        kind: "text";
        max?: number;
        dir?: "ltr" | "rtl" | "auto";
        placeholder?: string;
        /** Codes: capitals only, no spaces. */
        code?: boolean;
      }
    | { kind: "long"; max?: number; rows?: number; dir?: "ltr" | "rtl" | "auto" }
    | { kind: "rupees"; placeholder?: string }
    | {
        kind: "number";
        min?: number;
        max?: number;
        /** Digits after the point; 0 unless said. */
        decimals?: number;
        suffix?: string;
        /** Stored as value × scale (percent kept in basis points, km in metres). */
        scale?: number;
        placeholder?: string;
      }
    | { kind: "phone" }
    | { kind: "switch" }
    | { kind: "choice"; options: Option[]; none?: string }
    | { kind: "pick"; options: Option[]; none?: string; placeholder?: string }
    | { kind: "many"; options: Option[]; all: string; placeholder?: string }
    | {
        kind: "photo";
        bucket: "product-images" | "shop-media";
        folder: string;
        shape?: "square" | "wide";
      }
    | { kind: "moment" }
    /** A calendar day in Pakistan, YYYY-MM-DD ("the money came yesterday"). */
    | { kind: "day"; min?: string; max?: string }
    | { kind: "time" }
    /** A few choices, any number of them. An empty list is kept as an empty list. */
    | { kind: "chips"; options: Option[] }
    /** Words of the team's own ("near the masjid", "big order"); `known` are used already. */
    | { kind: "tags"; known: string[] }
    /** Where a tap goes: one of the known places, or an address typed in (`inApp`: only ours). */
    | { kind: "link"; places: Option[]; none: string; inApp?: boolean }
    /** Parts of a screen: their order, and which are shown. Held as "id" or "-id" (hidden). */
    | { kind: "sections"; options: Option[] }
    /**
     * A pin on the map: one box, two columns (`name` holds the latitude, `lng` the longitude).
     * `radius` names the box that says how far around it, drawn as a circle.
     */
    | { kind: "spot"; lng: string; radius?: string }
    /** A week of opening hours (core/hours.ts). */
    | { kind: "hours" }
  );

export type FieldGroup = { title?: string; hint?: string; fields: FieldSpec[] };

/** What a box holds while someone types in it. */
export type FieldInput = string | boolean | string[];

const MINUTES_AHEAD = 5 * 60; // Asia/Karachi, no daylight saving

/** ISO time to what a datetime-local box wants, on a Pakistani clock. */
export function toLocalMoment(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() + MINUTES_AHEAD * 60_000).toISOString().slice(0, 16);
}

export function fromLocalMoment(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const date = new Date(`${local}:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const tidy = (value: number, decimals: number) => String(Number(value.toFixed(decimals)));

export function toInput(spec: FieldSpec, value: unknown): FieldInput {
  switch (spec.kind) {
    case "switch":
      return value === true;
    case "many":
    case "chips":
    case "tags":
      return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    case "sections":
      return Array.isArray(value)
        ? value.map((part: { id: string; on: boolean }) => (part.on ? part.id : `-${part.id}`))
        : [];
    case "hours":
      return hoursToLines(value);
    case "rupees":
      return typeof value === "number" ? String(paisaToRupees(value)) : "";
    case "number":
      return typeof value === "number" ? tidy(value / (spec.scale ?? 1), spec.decimals ?? 0) : "";
    case "phone":
      return typeof value === "string" && value !== ""
        ? formatPkMobileInput(value.replace(/^\+92/, "0")).value
        : "";
    case "moment":
      return typeof value === "string" ? toLocalMoment(value) : "";
    default:
      return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  }
}

/** A row from the database to what its box shows. */
export function inputOf(spec: FieldSpec, row: Record<string, unknown>): FieldInput {
  if (spec.kind !== "spot") return toInput(spec, row[spec.name]);
  const [lat, lng] = [row[spec.name], row[spec.lng]];
  return typeof lat === "number" && typeof lng === "number" ? `${lat}, ${lng}` : "";
}

const decimal = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const spotPatterns = [
  // Pasted from Google Maps: the pin itself, a shared point, the middle of the view.
  new RegExp(`!3d${decimal}!4d${decimal}`),
  new RegExp(`[?&](?:q|ll|query|destination)=${decimal}(?:,|%2C)\\s*${decimal}`, "i"),
  new RegExp(`@${decimal},${decimal}`),
  new RegExp(`^${decimal}\\s*[,\\s]\\s*${decimal}$`),
];

/** "25.396, 68.3578" or a Google Maps address to a point on the map. */
export function parseSpot(text: string): { lat: number; lng: number } | null {
  for (const pattern of spotPatterns) {
    const found = pattern.exec(text.trim());
    if (!found) continue;
    const [lat, lng] = [Number(found[1]), Number(found[2])];
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }
  return null;
}

export type FieldProblem =
  | "required"
  | "number"
  | "low"
  | "high"
  | "phone"
  | "code"
  | "long"
  | "link"
  | "place"
  | "spot"
  | "day"
  | "hours";

/** What a box allows, for the words that say what is wrong with it. */
export function limitsOf(spec: FieldSpec): { min: string; max: string } {
  if (spec.kind === "day") {
    const say = (day: string | undefined) => (day ? dayText(day) : "");
    return { min: say(spec.min), max: say(spec.max) };
  }
  const { min, max } = { min: undefined, max: undefined, ...spec };
  return { min: String(min ?? 0), max: String(max ?? 0) };
}

/** An address inside the app; the same rule as private.valid_link(). */
const inside = /^\/([A-Za-z0-9_-][A-Za-z0-9/_?=&.%-]*)?$/;

/** A typed box back to what the database stores, or what is wrong with it. */
export function toValue(
  spec: FieldSpec,
  input: FieldInput,
): { ok: true; value: PatchValue } | { ok: false; problem: FieldProblem } {
  if (spec.kind === "switch") return { ok: true, value: input === true };
  if (spec.kind === "many") {
    const list = Array.isArray(input) ? input : [];
    if (spec.required && list.length === 0) return { ok: false, problem: "required" };
    return { ok: true, value: list.length > 0 ? list : null };
  }
  if (spec.kind === "chips" || spec.kind === "tags") {
    const list = Array.isArray(input) ? input : [];
    if (spec.required && list.length === 0) return { ok: false, problem: "required" };
    return { ok: true, value: list };
  }
  if (spec.kind === "sections") {
    const list = Array.isArray(input) ? input : [];
    return {
      ok: true,
      value: list.map((part) => ({ id: part.replace(/^-/, ""), on: !part.startsWith("-") })),
    };
  }
  if (spec.kind === "hours") {
    const week = linesToHours(Array.isArray(input) ? input : []);
    return week ? { ok: true, value: week } : { ok: false, problem: "hours" };
  }
  const text = typeof input === "string" ? input.trim() : "";
  if (text === "") {
    return spec.required
      ? { ok: false, problem: "required" }
      : { ok: true, value: spec.blank ?? null };
  }
  switch (spec.kind) {
    case "rupees": {
      const paisa = parseRupees(text);
      return paisa === null ? { ok: false, problem: "number" } : { ok: true, value: paisa };
    }
    case "number": {
      const decimals = spec.decimals ?? 0;
      const pattern = decimals > 0 ? new RegExp(`^-?\\d+(\\.\\d{1,${decimals}})?$`) : /^-?\d+$/;
      if (!pattern.test(text.replaceAll(",", ""))) return { ok: false, problem: "number" };
      const number = Number(text.replaceAll(",", ""));
      if (spec.min !== undefined && number < spec.min) return { ok: false, problem: "low" };
      if (spec.max !== undefined && number > spec.max) return { ok: false, problem: "high" };
      const stored = number * (spec.scale ?? 1);
      return { ok: true, value: spec.scale ? Math.round(stored) : stored };
    }
    case "phone": {
      const phone = normalizePkMobile(text);
      return phone ? { ok: true, value: phone } : { ok: false, problem: "phone" };
    }
    case "moment": {
      const iso = fromLocalMoment(text);
      return iso ? { ok: true, value: iso } : { ok: false, problem: "required" };
    }
    case "day": {
      const day = dayOf(text);
      const fits = day !== null && day >= (spec.min ?? day) && day <= (spec.max ?? day);
      return fits ? { ok: true, value: day } : { ok: false, problem: "day" };
    }
    case "time":
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(text)
        ? { ok: true, value: text }
        : { ok: false, problem: "required" };
    case "link":
      return text.length <= 300 &&
        (inside.test(text) || (!spec.inApp && /^https:\/\/[^\s<>"]+$/.test(text)))
        ? { ok: true, value: text }
        : { ok: false, problem: spec.inApp ? "place" : "link" };
    case "spot": {
      const spot = parseSpot(text);
      return spot ? { ok: true, value: [spot.lat, spot.lng] } : { ok: false, problem: "spot" };
    }
    case "text":
      if (spec.max && text.length > spec.max) return { ok: false, problem: "long" };
      if (spec.code && !/^[A-Za-z0-9]{3,20}$/.test(text)) return { ok: false, problem: "code" };
      return { ok: true, value: spec.code ? text.toUpperCase() : text };
    case "long":
      if (spec.max && text.length > spec.max) return { ok: false, problem: "long" };
      return { ok: true, value: text };
    default:
      return { ok: true, value: text };
  }
}

const same = (spec: FieldSpec, a: FieldInput | undefined, b: FieldInput): boolean => {
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
  if (a.length !== b.length) return false;
  // The order matters only where the list is an order.
  return spec.kind === "sections"
    ? a.every((item, index) => item === b[index])
    : a.every((item) => b.includes(item));
};

/** Whether a box is asked, going by the others. */
export function isAsked(spec: FieldSpec, now: Record<string, FieldInput>): boolean {
  if (!spec.when) return true;
  const other = now[spec.when.field];
  return typeof other === "string" && spec.when.is.includes(other);
}

/** Which boxes someone has changed. */
export function changedFields(
  specs: readonly FieldSpec[],
  start: Record<string, FieldInput>,
  now: Record<string, FieldInput>,
): FieldSpec[] {
  return specs.filter((spec) => !same(spec, start[spec.name], now[spec.name] ?? ""));
}

/** What one box writes: its column, or for a map pin both of them. */
function columnsOf(spec: FieldSpec, value: PatchValue): Record<string, PatchValue> {
  if (spec.kind !== "spot") return { [spec.name]: value };
  const [lat = null, lng = null] = Array.isArray(value) ? value : [];
  return { [spec.name]: lat, [spec.lng]: lng };
}

/** Only what changed, ready to save; or the boxes that need another look. */
export function buildPatch(
  specs: readonly FieldSpec[],
  start: Record<string, FieldInput>,
  now: Record<string, FieldInput>,
  isNew: boolean,
): { patch: Record<string, PatchValue>; problems: Record<string, FieldProblem> } {
  const patch: Record<string, PatchValue> = {};
  const problems: Record<string, FieldProblem> = {};
  const changed = new Set(changedFields(specs, start, now).map((spec) => spec.name));
  for (const spec of specs) {
    if (!isAsked(spec, now)) continue;
    const input = now[spec.name] ?? "";
    const answer = toValue(spec, input);
    if (!answer.ok) {
      // A box that has just appeared is checked too, though nobody has touched it.
      const appeared = spec.when !== undefined && changed.has(spec.when.field);
      if (isNew || appeared || changed.has(spec.name)) problems[spec.name] = answer.problem;
      continue;
    }
    // A new row also says what was left as it was (a switch that is on), but not empty boxes.
    if (changed.has(spec.name) || (isNew && answer.value !== null)) {
      Object.assign(patch, columnsOf(spec, answer.value));
    }
  }
  return { patch, problems };
}
