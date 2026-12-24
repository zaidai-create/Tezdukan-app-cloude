import "server-only";
import { cache } from "react";
import { plainText, type TextProblem, tryText } from "@/i18n/check-text";
import { loadMessages, textAt } from "@/i18n/messages";
import type { OwnText } from "./data";
import { contentLocales, type ContentLocale } from "./locales";
import { partOf, type WordPart } from "./parts";

type Json = { [key: string]: Json | string };

/** One text of the app in every language: as it came, and as the team rewrote it. */
export type Word = {
  key: string;
  part: WordPart;
  texts: Record<ContentLocale, { original: string; own: string | null; reads: string }>;
};

export const WORDS_PER_PAGE = 40;

function flatten(messages: Json, prefix = "", out = new Map<string, string>()) {
  for (const [name, value] of Object.entries(messages)) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (typeof value === "string") out.set(key, value);
    else flatten(value, key, out);
  }
  return out;
}

const originals = cache(async (locale: ContentLocale) =>
  flatten((await loadMessages(locale)) as Json),
);

/** Letters that are typed in more than one way count as one, and so do capitals. */
const plain = (text: string) =>
  text
    .toLocaleLowerCase("en")
    .replaceAll("ي", "ی")
    .replaceAll("ك", "ک")
    .replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export type WordFilter = { query?: string; changed: boolean; part: WordPart | null };

/**
 * Every text that matches, best match first: someone copies the words off a button and wants
 * that button. The panel's own words only come when asked for.
 */
export async function findWords(
  filter: WordFilter,
  own: OwnText[],
  page: number,
): Promise<{ total: number; rows: Word[] }> {
  const maps = await Promise.all(contentLocales.map(originals));
  const mine = new Map(own.map((row) => [`${row.locale}:${row.key}`, row.value]));
  const query = plain(filter.query ?? "");
  const wanted = query.split(" ").filter(Boolean);
  const found: { key: string; part: WordPart; rank: number; length: number }[] = [];

  for (const key of maps[0]?.keys() ?? []) {
    const part = partOf(key);
    if (!part || (filter.part ? part !== filter.part : part === "panel" && !filter.changed)) {
      continue;
    }
    const texts = contentLocales.flatMap((locale, index) => {
      const changed = mine.get(`${locale}:${key}`);
      const original = maps[index]?.get(key) ?? "";
      return changed ? [changed, original] : [original];
    });
    if (filter.changed && texts.length === contentLocales.length) continue;
    if (wanted.length === 0) {
      found.push({ key, part, rank: 0, length: 0 });
      continue;
    }
    const lines = texts.map(plain);
    const all = `${lines.join("\n")}\n${key.toLowerCase()}`;
    if (!wanted.every((word) => all.includes(word))) continue;
    const rank = lines.includes(query) ? 0 : lines.some((line) => line.startsWith(query)) ? 1 : 2;
    found.push({ key, part, rank, length: lines[0]?.length ?? 0 });
  }
  if (wanted.length > 0) found.sort((a, b) => a.rank - b.rank || a.length - b.length);

  const rows = found
    .slice((page - 1) * WORDS_PER_PAGE, page * WORDS_PER_PAGE)
    .map(({ key, part }): Word => {
      const texts = contentLocales.map((locale, index) => {
        const original = maps[index]?.get(key) ?? "";
        const changed = mine.get(`${locale}:${key}`) ?? null;
        return [
          locale,
          { original, own: changed, reads: plainText(locale, changed ?? original) },
        ] as const;
      });
      return { key, part, texts: Object.fromEntries(texts) as Word["texts"] };
    });
  return { total: found.length, rows };
}

/**
 * What is wrong with new words for a text, before they are saved: the app would show the bare
 * key in their place. Null when they are fine; an empty text means "the original again".
 */
export async function wrongWords(
  locale: ContentLocale,
  key: string,
  text: string,
): Promise<TextProblem | "missing" | null> {
  const original = textAt(await loadMessages(locale), key);
  if (original === null) return "missing";
  return text.trim() === "" ? null : tryText(locale, original, text).problem;
}
