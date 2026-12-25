import type en from "../../messages/en.json";
import type { Locale } from "./locales";

export type Messages = typeof en;

type Json = { [key: string]: Json | string };

const loaders: Record<Locale, () => Promise<{ default: Json }>> = {
  en: () => import("../../messages/en.json"),
  ur: () => import("../../messages/ur.json"),
  "ur-Latn": () => import("../../messages/ur-Latn.json"),
  sd: () => import("../../messages/sd.json"),
};

/** Fallback chain per locale; the last entry wins. English is always the base. */
const chains: Record<Locale, readonly Locale[]> = {
  en: ["en"],
  ur: ["en", "ur"],
  "ur-Latn": ["en", "ur-Latn"],
  sd: ["en", "ur", "sd"],
};

export function mergeMessages(base: Json, override: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = out[key];
    out[key] =
      typeof value === "object" && typeof current === "object"
        ? mergeMessages(current, value)
        : value;
  }
  return out;
}

/** The group of texts a key is in and its name there. Null for a key that is not a text. */
function placeOf(messages: object, key: string): { group: Json; name: string } | null {
  const path = key.split(".");
  const name = path.pop();
  let group: unknown = messages;
  for (const part of path) {
    group =
      typeof group === "object" && group !== null && Object.hasOwn(group, part)
        ? (group as Json)[part]
        : undefined;
  }
  if (!name || typeof group !== "object" || group === null) return null;
  const texts = group as Json;
  return Object.hasOwn(texts, name) && typeof texts[name] === "string"
    ? { group: texts, name }
    : null;
}

/** One text by its key ("storefront.nearbyTitle"); null when there is none. */
export function textAt(messages: object, key: string): string | null {
  const place = placeOf(messages, key);
  const text = place?.group[place.name];
  return typeof text === "string" ? text : null;
}

/**
 * Puts the team's own words over the ones that came with the app. Only an existing text can be
 * changed: an unknown key, or one that names a group, is left alone.
 */
export function overrideMessages<T extends object>(messages: T, words: Record<string, string>): T {
  const entries = Object.entries(words).filter(([, text]) => text.trim() !== "");
  if (entries.length === 0) return messages;
  const out = structuredClone(messages);
  for (const [key, text] of entries) {
    const place = placeOf(out, key);
    if (place) place.group[place.name] = text;
  }
  return out;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  const layers = await Promise.all(chains[locale].map((l) => loaders[l]().then((m) => m.default)));
  return layers.reduce((acc, layer) => mergeMessages(acc, layer), {} as Json) as Messages;
}
