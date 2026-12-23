import { z } from "zod";
import type { Locale } from "@/i18n/locales";

/**
 * What the team sets in the control panel and the whole app obeys (table platform_settings).
 * The database keeps only what was changed; everything else comes from `platformDefaults`,
 * which must say the same as private.platform_defaults() in the database.
 *
 * Every field falls back on its own, so one bad value can never take the app down.
 */
export const homeSectionIds = [
  "banners",
  "categories",
  "spotlights",
  "moment",
  "buy_again",
  "deals",
  "aisles",
  "brands",
  "dukans",
  "more_aisles",
  "grow",
] as const;
export type HomeSectionId = (typeof homeSectionIds)[number];

export const announcementTones = ["info", "offer", "warning"] as const;
export type AnnouncementTone = (typeof announcementTones)[number];
export const announcementAudiences = ["customer", "dukandar", "distributor", "website"] as const;
export type AnnouncementAudience = (typeof announcementAudiences)[number];

const words = z.string().nullable().catch(null);
const paisa = (fallback: number) => z.number().int().min(0).catch(fallback);
const on = z.boolean().catch(true);
const off = z.boolean().catch(false);

export const orderingSchema = z.object({
  customer_orders: on,
  stock_orders: on,
  opens_at: words,
  closes_at: words,
  message_en: words,
  message_ur: words,
  message_rl: words,
});
export const maintenanceSchema = z.object({
  on: off,
  back_at: words,
  message_en: words,
  message_ur: words,
  message_rl: words,
});
export const deliverySchema = z.object({
  decided_by: z.enum(["dukan", "platform"]).catch("dukan"),
  fee_paisa: paisa(5_000),
  free_above_paisa: paisa(150_000),
  min_order_paisa: paisa(30_000),
  eta_minutes: z.number().int().min(1).catch(45),
});
export const announcementSchema = z.object({
  on: off,
  tone: z.enum(announcementTones).catch("info"),
  text_en: words,
  text_ur: words,
  text_rl: words,
  audiences: z
    .array(z.enum(announcementAudiences))
    .catch((): AnnouncementAudience[] => ["customer", "dukandar", "distributor"]),
  link: words,
  starts_at: words,
  ends_at: words,
});
export const supportSchema = z.object({
  whatsapp: words,
  phone: words,
  email: words,
  hours: words,
});
export const androidSchema = z.object({
  latest_code: z.number().int().nullable().catch(null),
  latest_name: words,
  download_url: words,
  min_code: z.number().int().nullable().catch(null),
});
export const featuresSchema = z.object({
  google_sign_in: on,
  assistant: on,
  launch_ad: on,
  new_dukans: on,
  new_distributors: on,
});
export const homeSchema = z.object({
  sections: z
    .array(z.object({ id: z.enum(homeSectionIds), on: z.boolean() }))
    .catch(() => homeSectionIds.map((id) => ({ id, on: true }))),
});
export const moneySchema = z.object({ commission_bps: z.number().int().min(0).catch(0) });

const groups = {
  ordering: orderingSchema,
  maintenance: maintenanceSchema,
  delivery: deliverySchema,
  announcement: announcementSchema,
  support: supportSchema,
  android: androidSchema,
  features: featuresSchema,
  home: homeSchema,
} as const;

export type PlatformConfig = { [K in keyof typeof groups]: z.infer<(typeof groups)[K]> };
export type PlatformKey = keyof PlatformConfig;

/** Rows of platform_settings (any subset, any rubbish) into a complete config. */
export function parsePlatform(
  rows: readonly { key: string; value: unknown }[] | null | undefined,
): PlatformConfig {
  const values = new Map((rows ?? []).map((row) => [row.key, row.value]));
  const read = <K extends PlatformKey>(key: K): PlatformConfig[K] => {
    const value = values.get(key);
    const object = typeof value === "object" && value !== null ? value : {};
    // Every field has its own fallback, so parsing an object never throws.
    return groups[key].parse(object) as PlatformConfig[K];
  };
  return {
    ordering: read("ordering"),
    maintenance: read("maintenance"),
    delivery: read("delivery"),
    announcement: read("announcement"),
    support: read("support"),
    android: read("android"),
    features: read("features"),
    home: withEverySection(read("home")),
  };
}

/** A section added in a newer version of the app still shows, after the ones already placed. */
function withEverySection(home: PlatformConfig["home"]): PlatformConfig["home"] {
  const placed = new Set(home.sections.map((section) => section.id));
  const missing = homeSectionIds.filter((id) => !placed.has(id)).map((id) => ({ id, on: true }));
  return { sections: [...home.sections, ...missing] };
}

export const platformDefaults: PlatformConfig = parsePlatform([]);

/** The team writes in English, Urdu and Roman Urdu; a missing one falls back to another. */
export function inLocale(
  texts: { en: string | null; ur: string | null; rl: string | null },
  locale: string,
): string | null {
  const order: Record<Locale, readonly (keyof typeof texts)[]> = {
    en: ["en", "rl", "ur"],
    ur: ["ur", "rl", "en"],
    "ur-Latn": ["rl", "en", "ur"],
    sd: ["ur", "rl", "en"],
  };
  for (const key of order[locale as Locale] ?? order.en) {
    const text = texts[key]?.trim();
    if (text) return text;
  }
  return null;
}

export function announcementText(config: PlatformConfig, locale: string): string | null {
  const { text_en, text_ur, text_rl } = config.announcement;
  return inLocale({ en: text_en, ur: text_ur, rl: text_rl }, locale);
}

/** Whether the announcement is up for these readers at this moment. */
export function announcementShowing(
  { announcement }: PlatformConfig,
  audience: AnnouncementAudience,
  now: Date,
): boolean {
  if (!announcement.on || !announcement.audiences.includes(audience)) return false;
  if (announcement.starts_at && new Date(announcement.starts_at) > now) return false;
  if (announcement.ends_at && new Date(announcement.ends_at) <= now) return false;
  return true;
}

/** "HH:MM" in Pakistan right now. */
function clockNow(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Karachi",
  }).format(now);
}

/** Order hours may cross midnight (10:00 to 02:00), the way many dukans work in Ramzan. */
export function withinHours(opens: string | null, closes: string | null, now: Date): boolean {
  if (!opens || !closes || opens === closes) return true;
  const clock = clockNow(now);
  return opens < closes ? clock >= opens && clock < closes : clock >= opens || clock < closes;
}

export type OrderingState =
  | { open: true }
  | { open: false; why: "paused" | "hours"; opensAt: string | null; closesAt: string | null };

/** Can this kind of order be placed right now? The database asks the same before it writes one. */
export function orderingState(
  { ordering }: PlatformConfig,
  kind: "customer" | "stock",
  now: Date,
): OrderingState {
  const { opens_at: opensAt, closes_at: closesAt } = ordering;
  const allowed = kind === "customer" ? ordering.customer_orders : ordering.stock_orders;
  if (!allowed) return { open: false, why: "paused", opensAt, closesAt };
  if (kind === "customer" && !withinHours(opensAt, closesAt, now)) {
    return { open: false, why: "hours", opensAt, closesAt };
  }
  return { open: true };
}

export function orderingMessage(config: PlatformConfig, locale: string): string | null {
  const { message_en, message_ur, message_rl } = config.ordering;
  return inLocale({ en: message_en, ur: message_ur, rl: message_rl }, locale);
}

export function maintenanceMessage(config: PlatformConfig, locale: string): string | null {
  const { message_en, message_ur, message_rl } = config.maintenance;
  return inLocale({ en: message_en, ur: message_ur, rl: message_rl }, locale);
}

/** Names this announcement in the cookie that remembers it was closed: new words show again. */
export function announcementId(config: PlatformConfig): string {
  const { text_en, text_ur, text_rl, link, tone } = config.announcement;
  let hash = 5381;
  for (const char of [text_en, text_ur, text_rl, link, tone].join("|")) {
    hash = ((hash << 5) + hash + (char.codePointAt(0) ?? 0)) | 0;
  }
  return (hash >>> 0).toString(36);
}
export const ANNOUNCEMENT_COOKIE = "td_ann";

/** "21:30" as people say it: 9:30 pm. Times stay left to right in every language. */
export function clockLabel(time: string | null): string {
  const match = /^(\d{2}):(\d{2})$/.exec(time ?? "");
  if (!match) return "";
  const hour = Number(match[1]);
  const minutes = match[2] === "00" ? "" : `:${match[2]}`;
  return `${hour % 12 === 0 ? 12 : hour % 12}${minutes} ${hour < 12 ? "am" : "pm"}`;
}
