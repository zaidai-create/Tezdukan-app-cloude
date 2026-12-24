import "server-only";
import { getTranslations } from "next-intl/server";
import { cache } from "react";
import { z } from "zod";
import { type ContentSlug, contentSlugs, legalDocs } from "@/features/legal/docs";
import { locales } from "@/i18n/locales";
import { read } from "../core/rpc";
import type { ContentLocale } from "./locales";

const pageSchema = z.object({
  id: z.string(),
  slug: z.string(),
  locale: z.enum(locales),
  title: z.string(),
  body_md: z.string(),
  version: z.number(),
  is_published: z.boolean(),
  updated_at: z.string(),
});
export type OwnPage = z.infer<typeof pageSchema>;

const textSchema = z.object({
  locale: z.enum(locales),
  key: z.string(),
  value: z.string(),
  updated_at: z.string(),
});
export type OwnText = z.infer<typeof textSchema>;

/** Pages and words the team wrote itself. */
export const getContent = cache(() =>
  read("admin_content", {}, z.object({ pages: z.array(pageSchema), texts: z.array(textSchema) })),
);

/** What people read now: ours, a draft nobody sees yet, or the words that came with the app. */
export type PageState = "live" | "draft" | "app";
export const pageState = (page: OwnPage | undefined): PageState =>
  page ? (page.is_published ? "live" : "draft") : "app";

export const isContentSlug = (value: string): value is ContentSlug =>
  (contentSlugs as readonly string[]).includes(value);

/** The page as it came with the app, written the way the editor writes: a start to change. */
export async function builtInPage(
  slug: ContentSlug,
  locale: ContentLocale,
): Promise<{ title: string; body: string }> {
  const t = await getTranslations({ locale, namespace: "legal" });
  const { name, sections } = legalDocs[slug];
  return {
    title: t(`${name}.title`),
    body: sections
      .map(
        (section) =>
          `## ${t(`${name}.${section}.title` as "terms.s1.title")}\n\n${t(`${name}.${section}.body` as "terms.s1.body")}`,
      )
      .join("\n\n"),
  };
}
