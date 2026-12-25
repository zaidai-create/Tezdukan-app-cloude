/** The pages the team can write itself. Without a published one, the app shows its own words. */
export const contentSlugs = ["terms", "privacy", "refund-policy"] as const;
export type ContentSlug = (typeof contentSlugs)[number];

/** The words that came with the app: a title and short sections (messages: legal). */
export const legalDocs = {
  terms: { name: "terms", sections: ["s1", "s2", "s3", "s4", "s5", "s6"] },
  privacy: { name: "privacy", sections: ["s1", "s2", "s3", "s4", "s5"] },
  "refund-policy": { name: "refund", sections: ["s1", "s2", "s3"] },
} as const satisfies Record<ContentSlug, { name: string; sections: readonly string[] }>;
