import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import type { Locale } from "./locales";

/** `broken`: a mark is not closed. `unknown`: it asks for something the app does not fill in. */
export type TextProblem = "broken" | "unknown";

type Fill = string | number | Date | ((chunks: ReactNode) => ReactNode);

/** The names in { } and the <marks> of a message, each with something to put in their place. */
function samples(original: string): Record<string, Fill> {
  const out: Record<string, Fill> = {};
  for (const [, name, type] of original.matchAll(/\{\s*(\w+)\s*(?:,\s*(\w+))?/g)) {
    if (!name || name in out) continue;
    out[name] =
      type === "plural" || type === "number" || type === "selectordinal"
        ? 3
        : type === "date" || type === "time"
          ? new Date("2026-01-15T10:00:00Z")
          : `[${name}]`;
  }
  for (const [, tag] of original.matchAll(/<(\w+)>/g)) if (tag) out[tag] = (chunks) => chunks;
  return out;
}

const words = (node: ReactNode): string =>
  Array.isArray(node)
    ? node.map(words).join("")
    : typeof node === "string" || typeof node === "number"
      ? String(node)
      : "";

/**
 * Tries a rewritten message the way the app will use it: with the values the original gets. Says
 * what is wrong, or how it reads ("3 orders").
 */
export function tryText(
  locale: Locale,
  original: string,
  text: string,
): { problem: TextProblem } | { problem: null; reads: string } {
  let problem: TextProblem | null = null;
  const t = createTranslator({
    locale,
    messages: { text },
    onError: (error) => {
      problem = error.code === "INVALID_MESSAGE" ? "broken" : "unknown";
    },
  });
  const reads = words(t.rich("text", samples(original) as never));
  return problem ? { problem } : { problem: null, reads };
}

/** The same with the names in place of plural rules, for a list: "[count] orders". */
export function plainText(locale: Locale, text: string): string {
  const result = tryText(locale, text, text);
  return result.problem === null ? result.reads : text;
}
