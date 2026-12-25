import { type Locale, speechLang } from "@/i18n/locales";

/** The three ways a help text is written. English is always there, the others may be missing. */
export type Written = { en: string; ur: string | null; roman: string | null };

/** The words for this reader, else the closest ones they can read. */
export function wordsFor(locale: Locale, text: Written): string {
  if (locale === "ur-Latn") return text.roman ?? text.en;
  if (locale === "ur" || locale === "sd") return text.ur ?? text.en;
  return text.en;
}

/**
 * What the phone's voice reads. It cannot read Urdu written in English letters, so someone who
 * reads Roman Urdu hears the same answer from the Urdu text.
 */
export function aloudFor(locale: Locale, text: Written): { text: string; lang: string } {
  if (locale !== "en" && text.ur) return { text: text.ur, lang: speechLang.ur };
  return { text: text.en, lang: speechLang.en };
}
