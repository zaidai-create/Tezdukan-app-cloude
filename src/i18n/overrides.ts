import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { tryText } from "./check-text";
import type { Locale } from "./locales";
import { loadMessages, textAt } from "./messages";

/** Cache tag of the words the team has changed in the control panel. */
export const APP_TEXTS_TAG = "app-texts";

/**
 * Words the team has rewritten in the control panel (table app_texts), by message key. They are
 * part of every page's static shell, so they are cached; saving one expires the cache. A build
 * without a database simply uses the words that came with the app, and asks again soon.
 */
export async function getWordOverrides(locale: Locale): Promise<Record<string, string>> {
  "use cache";
  cacheTag(APP_TEXTS_TAG);
  try {
    const supabase = createClient<Database>(
      publicEnv.NEXT_PUBLIC_SUPABASE_URL,
      publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    const { data, error } = await supabase
      .from("app_texts")
      .select("key, value")
      .eq("locale", locale)
      .not("value", "is", null)
      .limit(5000)
      .abortSignal(AbortSignal.timeout(4000));
    if (error) throw new Error(error.message);
    const messages = await loadMessages(locale);
    cacheLife({ stale: 300, revalidate: 300, expire: 60 * 60 * 24 * 30 });
    return Object.fromEntries(
      data.flatMap(({ key, value }) => {
        const original = textAt(messages, key);
        // A later version of the app may fill in other names: then its own words are right.
        const fits =
          original !== null && value && tryText(locale, original, value).problem === null;
        return fits ? [[key, value]] : [];
      }),
    );
  } catch {
    cacheLife({ stale: 30, revalidate: 30, expire: 60 * 60 });
    return {};
  }
}
