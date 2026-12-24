/** The languages the owner writes a message in: English, Urdu, Roman Urdu. */
export const tongues = ["en", "ur", "rl"] as const;
export type Tongue = (typeof tongues)[number];

/** People write in the language they read, so their own one is open first. */
export function tongueOf(locale: string): Tongue {
  if (locale === "ur-Latn") return "rl";
  return locale === "en" ? "en" : "ur";
}
