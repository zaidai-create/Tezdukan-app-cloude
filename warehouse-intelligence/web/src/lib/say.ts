/** Every text stands in both languages right where it is used, so that none can be forgotten. */
export type Lang = "en" | "ur";

const KEY = "wi.lang";
let lang: Lang = (() => {
  try {
    const kept = localStorage.getItem(KEY);
    if (kept === "en" || kept === "ur") return kept;
  } catch {
    /* no storage: fine */
  }
  return typeof navigator !== "undefined" && navigator.language?.startsWith("ur") ? "ur" : "en";
})();
const listeners = new Set<() => void>();

export const language = () => lang;
export const onLanguage = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

export function dress() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
}

export function speak(next: Lang) {
  if (next === lang) return;
  lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* no storage: the choice lasts until the page is closed */
  }
  dress();
  for (const f of listeners) f();
}

export const t = (en: string, ur: string): string => (lang === "ur" ? ur : en);

/** `many(3, "carton", "cartons", "کارٹن")` */
export const many = (n: number, one: string, more: string, ur: string): string => `${num(n)} ${lang === "ur" ? ur : Math.abs(n) === 1 ? one : more}`;

const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const num = (n: number | null | undefined): string => (n == null ? "–" : plain.format(n));

/** Money is kept in paisa. Paisa are shown only when there are any. */
export function rupees(paisa: number | null | undefined): string {
  if (paisa == null) return "–";
  const whole = paisa % 100 === 0;
  return `Rs ${(paisa / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** For a headline: Rs 4.25 million, or 42.5 lakh in Urdu, as people say it. */
export function shortRupees(paisa: number | null | undefined): string {
  if (paisa == null) return "–";
  const r = paisa / 100;
  if (Math.abs(r) < 100_000) return `Rs ${Math.round(r).toLocaleString("en-US")}`;
  if (Math.abs(r) >= 10_000_000) return `Rs ${plain.format(r / 10_000_000)} ${t("crore", "کروڑ")}`;
  return `Rs ${plain.format(r / 100_000)} ${t("lakh", "لاکھ")}`;
}

let zone = "Asia/Karachi";
export const inZone = (name: string) => void (zone = name);
export const zoneName = () => zone;

const cache = new Map<string, Intl.DateTimeFormat>();
function form(options: Intl.DateTimeFormatOptions, locale = "en-GB"): Intl.DateTimeFormat {
  const key = zone + locale + JSON.stringify(options);
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale, { timeZone: zone, ...options })));
  return f;
}
const when = (at: string | number | Date) => (at instanceof Date ? at : new Date(at));
/** Times and dates read from left to right inside an Urdu sentence too. */
const ltr = (s: string) => (lang === "ur" ? `\u2066${s}\u2069` : s);

export const clock = (at: string | number | Date | null | undefined) => (at == null ? "–" : ltr(form({ hour: "numeric", minute: "2-digit", hour12: true }, "en-US").format(when(at)).toLowerCase()));
export const clockSeconds = (at: string | number | Date) => ltr(form({ hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }, "en-US").format(when(at)).toLowerCase());
export const date = (at: string | number | Date | null | undefined) => {
  if (at == null) return "–";
  // A plain day has no time zone.
  if (typeof at === "string" && /^\d{4}-\d\d-\d\d$/.test(at)) return ltr(at.split("-").reverse().join("/"));
  return ltr(form({ day: "2-digit", month: "2-digit", year: "numeric" }).format(when(at)));
};
/** The day in the warehouse as 2026-12-24. */
export const dayOf = (at: string | number | Date) => form({ year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(when(at));
export const today = () => dayOf(Date.now());
export function dayAdd(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const DAYS_UR = ["اتوار", "پیر", "منگل", "بدھ", "جمعرات", "جمعہ", "ہفتہ"];
export function dayName(day: string): string {
  if (day === today()) return t("Today", "آج");
  if (day === dayAdd(today(), -1)) return t("Yesterday", "کل");
  const d = new Date(`${day}T12:00:00Z`);
  return lang === "ur" ? DAYS_UR[d.getUTCDay()] : d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
}

/** "4:12 pm" today, "yesterday 4:12 pm", or the date. */
export function moment(at: string | number | Date | null | undefined): string {
  if (at == null) return "–";
  const day = dayOf(at);
  if (day === today()) return clock(at);
  if (day === dayAdd(today(), -1)) return `${t("yesterday", "کل")} ${clock(at)}`;
  return `${date(at)} ${clock(at)}`;
}

export function ago(at: string | number | Date | null | undefined, now = Date.now()): string {
  if (at == null) return "–";
  const s = Math.max(0, (now - when(at).getTime()) / 1000);
  if (s < 50) return t("just now", "ابھی");
  if (s < 3000) return `${Math.round(s / 60)} ${t("min ago", "منٹ پہلے")}`;
  if (s < 80_000) return `${Math.round(s / 3600)} ${t("h ago", "گھنٹے پہلے")}`;
  const days = Math.round(s / 86_400);
  return days <= 1 ? t("yesterday", "کل") : `${days} ${t("days ago", "دن پہلے")}`;
}

export function lasting(minutes: number): string {
  if (minutes < 1) return t("under a minute", "ایک منٹ سے کم");
  if (minutes < 60) return `${Math.round(minutes)} ${t("min", "منٹ")}`;
  return `${Math.floor(minutes / 60)} ${t("h", "گھنٹے")} ${Math.round(minutes % 60)} ${t("min", "منٹ")}`;
}

/** 0300 1234567 */
export function phone(e164: string | null | undefined): string {
  if (!e164) return "–";
  const m = /^\+92(\d{3})(\d{7})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]}` : e164;
}
