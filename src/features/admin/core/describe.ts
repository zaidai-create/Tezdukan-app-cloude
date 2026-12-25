import "server-only";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { defaultLocale, isLocale, type Locale, localeDir } from "@/i18n/locales";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { formatPkMobile } from "@/lib/phone";
import { hoursToLines, modeOf, readDay, slotsLabel } from "./hours";
import { screenName } from "./places";

/** What a change does, as the database rehearsed it (private.rehearse). */
export const previewSchema = z.object({
  action: z.string(),
  entity: z.string().nullable(),
  entity_id: z.string().nullable(),
  name: z.string().nullable(),
  key: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  shop: z.string().nullable(),
  org: z.string().nullable(),
});
export type Preview = z.infer<typeof previewSchema>;

/** One line of a change: the field in words, what it was, what it is now. */
export type ChangeLine = { field: string; label: string; before: string | null; after: string };

export type Logged = {
  action: string;
  key?: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

/** Keeps a value's own direction inside a sentence of the other one ("Rs 50" in Urdu). */
const own = (text: string) => `\u2068${text}\u2069`;

const hidden = new Set(["id", "created_at", "updated_at", "created_by", "slug", "search_text"]);

/** The panel's words where there is no page to read the language from (it speaks English). */
export const panelWords = () => getTranslations({ locale: defaultLocale, namespace: "admin" });

/**
 * Turns the columns and values in the log into words a shopkeeper would use. One place, so the
 * activity log, planned changes and the assistant's cards all speak the same way.
 */
export async function getDescriber(given?: Locale) {
  const [t, locale] = await Promise.all([
    given ? getTranslations({ locale: given, namespace: "admin" }) : getTranslations("admin"),
    given ?? getLocale(),
  ]);

  const label = (field: string, setting?: string | null): string => {
    const own = `settings.fields.${setting}.${field}`;
    if (setting && t.has(own as "settings.fields.ordering.opens_at")) {
      return t(own as "settings.fields.ordering.opens_at");
    }
    const shared = `fields.${field}` as "fields.name";
    return t.has(shared) ? t(shared) : field.replaceAll("_", " ");
  };

  const value = (field: string, raw: unknown): string => {
    if (raw === null || raw === undefined || raw === "") return t("describe.empty");
    if (typeof raw === "boolean") return raw ? t("describe.on") : t("describe.off");
    if (typeof raw === "number") {
      if (field.endsWith("_paisa")) return formatRs(raw);
      if (field.endsWith("_bps")) return t("describe.percent", { value: raw / 100 });
      if (field === "percent") return t("describe.percent", { value: raw });
      if (field === "eta_minutes") return t("describe.minutes", { value: raw });
      if (field === "radius_m" || field === "delivery_radius_m") {
        return t("describe.km", { value: raw / 1000 });
      }
      return formatNumber(raw);
    }
    if (Array.isArray(raw)) {
      if (field === "sections") return sections(raw);
      if (raw.length === 0)
        return t(field === "area_ids" ? "describe.everywhere" : "describe.none");
      const words = raw.filter((item): item is string => typeof item === "string");
      const ids = words.some((word) => /^[0-9a-f]{8}-/.test(word));
      return ids || words.length !== raw.length
        ? t("describe.count", { count: raw.length })
        : words.map((word) => option(field, word)).join(", ");
    }
    if (field === "timings") {
      const lines = hoursToLines(raw);
      const mode = modeOf(lines);
      if (mode !== "same") return t(`form.hours.${mode}`);
      return slotsLabel(readDay(lines[0])) || t("form.hours.closed");
    }
    if (typeof raw === "object") return t("describe.changed");
    const text = String(raw);
    if (/_at$/.test(field) && !Number.isNaN(Date.parse(text))) {
      return field === "opens_at" || field === "closes_at" ? text : formatDateTime(text);
    }
    if (field === "phone" || field === "whatsapp") return formatPkMobile(text);
    if (field === "link") return screenName(t, text) ?? text;
    // A photo or another record: its name is not in the log.
    if (
      /(_path|_id|^path)$/.test(field) ||
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)
    ) {
      return t("describe.changed");
    }
    return option(field, text);
  };

  /** Known words (approved, offer, platform…) in the reader's language. */
  const option = (field: string, word: string): string => {
    for (const path of [
      `settings.options.${field}.${word}`,
      `options.${field}.${word}`,
      `desks.${word}`,
    ]) {
      if (/^[\w-]+(\.[\w-]+)*$/.test(path) && t.has(path as "settings.options.tone.info")) {
        return t(path as "settings.options.tone.info");
      }
    }
    return word;
  };

  const sections = (raw: unknown[]): string =>
    raw
      .filter(
        (part): part is { id: string; on: boolean } =>
          typeof part === "object" && part !== null && "id" in part && "on" in part,
      )
      .filter((part) => part.on)
      .map((part) => {
        const path = `control.sections.${part.id}` as "control.sections.banners";
        return t.has(path) ? t(path) : part.id;
      })
      .join(", ");

  const lines = ({ action, key, before, after }: Logged): ChangeLine[] =>
    Object.entries(after ?? before ?? {})
      // The title of a message is its name in the log already.
      .filter(
        ([field]) => !hidden.has(field) && !(field === "title" && action.startsWith("broadcast.")),
      )
      .map(([field, now]) => ({
        field,
        label: field === "enabled" && key ? label(key, "flags") : label(field, key),
        before: before && field in before ? value(field, before[field]) : null,
        after: after ? value(field, now) : t("describe.empty"),
      }));

  /** A line in a dukan's book: "TezDukan paid · Rs 450 · Bank transfer · TRX 0091". */
  const dues = ({ before, after }: Logged): string => {
    const row: Record<string, unknown> = { ...before, ...after };
    const kind = `money.lines.${row.kind}` as "money.lines.payment";
    const method = `orders.pay.${row.method}` as "orders.pay.cash";
    const paisa = typeof row.amount_paisa === "number" ? row.amount_paisa : 0;
    const sign = row.kind === "adjustment" ? (paisa > 0 ? "+ " : "− ") : "";
    return [
      t.has(kind) ? t(kind) : null,
      paisa === 0 ? null : `${sign}${formatRs(Math.abs(paisa))}`,
      typeof row.method === "string" && t.has(method) ? t(method) : null,
      row.reference,
      row.note,
      row.reason,
    ]
      .filter((part): part is string => typeof part === "string" && part !== "")
      .map(own)
      .join(" · ");
  };

  // The arrow points the way the reader reads.
  const arrow = isLocale(locale) && localeDir(locale) === "rtl" ? "←" : "→";

  /** "Delivery fee: Rs 50 → Rs 60", for one line of text. */
  const sentence = (change: Logged, most = 3): string => {
    if (change.action.startsWith("dues.")) return dues(change);
    const all = lines(change);
    const shown = all.slice(0, most).map((line) => {
      if (line.field === "is_active") {
        // These have no switch: they are taken off the board, or put back on it.
        if (/^(lead|task)\./.test(change.action)) {
          return change.after?.is_active === true ? t("crm.broughtBack") : t("crm.removed");
        }
        if (line.before !== null) return `${own(line.before)} ${arrow} ${own(line.after)}`;
      }
      return line.before === null || line.before === line.after
        ? `${line.label}: ${own(line.after)}`
        : `${line.label}: ${own(line.before)} ${arrow} ${own(line.after)}`;
    });
    if (all.length > most) shown.push(t("describe.more", { count: all.length - most }));
    return shown.join(" · ");
  };

  return { t, locale, label, value, lines, sentence };
}
