/**
 * Where in the app a text is seen: its first name (messages/en.json) says so. For the filter of
 * the words page; parts.test.ts keeps it complete.
 */
export const wordParts = {
  customer: ["storefront", "product", "cart", "addresses", "map"],
  orders: ["customerOrders", "riders"],
  dukan: ["home", "shopDash", "shopProducts", "shopReport", "onlineDukan", "storeDesign", "udhaar"],
  wholesale: ["ordering"],
  distributor: ["distributor", "catalog"],
  account: ["account", "settings", "auth", "validation", "onboarding", "applications"],
  messages: ["notifications", "chat", "help"],
  assistant: ["munshi"],
  everywhere: [
    "meta",
    "brand",
    "common",
    "nav",
    "roles",
    "members",
    "states",
    "offlinePage",
    "command",
    "pwa",
    "welcome",
    "launchAd",
    "posters",
    "platform",
    "relative",
  ],
  legal: ["legal", "dataDeletion"],
  panel: ["admin"],
} as const satisfies Record<string, readonly string[]>;

export type WordPart = keyof typeof wordParts;
export const wordPartIds = Object.keys(wordParts) as WordPart[];

const partOfName = new Map(
  wordPartIds.flatMap((part) => wordParts[part].map((name) => [name as string, part] as const)),
);
export const partOf = (key: string): WordPart | null =>
  partOfName.get(key.slice(0, key.indexOf("."))) ?? null;
