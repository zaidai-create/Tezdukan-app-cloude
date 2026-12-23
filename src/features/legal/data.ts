import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/i18n/locales";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

export const CONTENT_PAGES_TAG = "content-pages";

/** The pages the team can write itself. Without a published one, the app shows its own words. */
export const contentSlugs = ["terms", "privacy", "refund-policy"] as const;
export type ContentSlug = (typeof contentSlugs)[number];
export type ContentPage = { title: string; body: string; updatedAt: string };

/** Which language to look for, in order: its own, then the closest one people can read. */
const readable: Record<Locale, readonly Locale[]> = {
  en: ["en"],
  ur: ["ur"],
  "ur-Latn": ["ur-Latn", "en"],
  sd: ["sd", "ur"],
};

/** Part of the static page, so it is cached; publishing one expires the cache. */
export async function getContentPage(
  slug: ContentSlug,
  locale: Locale,
): Promise<ContentPage | null> {
  "use cache";
  cacheTag(CONTENT_PAGES_TAG);
  try {
    const supabase = createClient<Database>(
      publicEnv.NEXT_PUBLIC_SUPABASE_URL,
      publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    const { data, error } = await supabase
      .from("content_pages")
      .select("locale, title, body_md, updated_at")
      .eq("slug", slug)
      .eq("is_published", true)
      .abortSignal(AbortSignal.timeout(4000));
    if (error) throw new Error(error.message);
    cacheLife({ stale: 300, revalidate: 300, expire: 60 * 60 * 24 * 30 });
    for (const wanted of readable[locale]) {
      const page = data.find((row) => row.locale === wanted && row.body_md.trim() !== "");
      if (page) return { title: page.title, body: page.body_md, updatedAt: page.updated_at };
    }
    return null;
  } catch {
    cacheLife({ stale: 30, revalidate: 30, expire: 60 * 60 });
    return null;
  }
}
