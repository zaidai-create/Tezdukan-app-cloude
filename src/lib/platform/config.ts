import "server-only";
import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { cache } from "react";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { parsePlatform, type PlatformConfig } from "./schema";

/**
 * The control panel's settings, read fresh once per request so a switch works at once on every
 * server. They are public (no session needed), and a failed read means the built-in defaults:
 * the app never stops because its settings could not be read. The database checks the ones that
 * matter (ordering, maintenance, registrations) again before it writes anything.
 */
export const getPlatform = cache(async (): Promise<PlatformConfig> => {
  await connection();
  try {
    const { data } = await publicClient().from("platform_settings").select("key, value");
    return parsePlatform(data);
  } catch {
    return parsePlatform([]);
  }
});

/** Reads as a visitor: no cookies, no session to refresh. */
export function publicClient() {
  return createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

const accessSchema = z.object({
  blocked: z.string().nullable().catch(null),
  desks: z.array(z.string()).catch(() => []),
});
export type MyAccess = z.infer<typeof accessSchema>;

/** Why this account is paused, if it is, and which desks of the control panel it has. */
export const getMyAccess = cache(async (): Promise<MyAccess> => {
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.rpc("my_access");
  const parsed = accessSchema.safeParse(data);
  return parsed.success ? parsed.data : { blocked: null, desks: [] };
});
