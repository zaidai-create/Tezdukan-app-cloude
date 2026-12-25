import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import sd from "./sd.json";
import ur from "./ur.json";
import urLatn from "./ur-Latn.json";

type Json = { [key: string]: Json | string };

function flatten(obj: Json, prefix = ""): Record<string, string> {
  return Object.entries(obj).reduce<Record<string, string>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") acc[path] = value;
    else Object.assign(acc, flatten(value, path));
    return acc;
  }, {});
}

const base = flatten(en);
const complete = { ur: flatten(ur), "ur-Latn": flatten(urLatn) };
/** The control panel is written in English only; what is missing elsewhere falls back to it. */
const isPanel = (key: string) => key.startsWith("admin.");
const everyoneReads = Object.keys(base).filter((key) => !isPanel(key));
const EMOJI = /\p{Extended_Pictographic}/u;

describe("message catalogues", () => {
  it.each(Object.entries(complete))("%s has exactly the English keys", (_locale, messages) => {
    const own = Object.keys(messages);
    expect(own.filter((key) => !isPanel(key)).sort()).toEqual([...everyoneReads].sort());
    for (const key of own) expect(base).toHaveProperty([key]);
  });

  it("Sindhi only contains keys that exist in English (it falls back to Urdu)", () => {
    for (const key of Object.keys(flatten(sd))) expect(base).toHaveProperty([key]);
  });

  // Each case formats the whole catalogue, which takes seconds on a busy machine.
  it.each([
    ["en", en],
    ["ur", ur],
    ["ur-Latn", urLatn],
    ["sd", sd],
  ] as const)("%s has no emoji and no empty strings", (_locale, messages) => {
    for (const [key, value] of Object.entries(flatten(messages as Json))) {
      expect(value.trim(), key).not.toBe("");
      expect(EMOJI.test(value), key).toBe(false);
    }
  });

  it.each([
    ["en", en],
    ["ur", ur],
    ["ur-Latn", urLatn],
  ] as const)(
    "%s messages are valid ICU and keep their placeholders",
    (locale, messages) => {
      const texts = flatten(messages as Json);
      const t = createTranslator({
        locale,
        messages: messages as Json,
        onError: (error) => {
          throw error;
        },
      });
      for (const [key, english] of Object.entries(base)) {
        if (texts[key] === undefined && isPanel(key)) continue;
        const placeholders = [...english.matchAll(/\{(\w+)/g)].map((m) => m[1] as string);
        const values = Object.fromEntries(
          placeholders.map((p) => [
            p,
            p === "count" || p === "seconds" || p === "percent" ? 3 : "x",
          ]),
        );
        expect(() => t(key as never, values as never), `${locale}:${key}`).not.toThrow();
        const own = texts[key] ?? "";
        for (const placeholder of placeholders)
          expect(own, `${locale}:${key}`).toContain(`{${placeholder}`);
      }
    },
    30_000,
  );
});
