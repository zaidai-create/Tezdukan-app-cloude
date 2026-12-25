/** The languages people can choose. Sindhi is not offered yet, so nobody writes it here. */
export const contentLocales = ["en", "ur", "ur-Latn"] as const;
export type ContentLocale = (typeof contentLocales)[number];

export const localeWriting: Record<ContentLocale, "ltr" | "rtl"> = {
  en: "ltr",
  ur: "rtl",
  "ur-Latn": "ltr",
};
