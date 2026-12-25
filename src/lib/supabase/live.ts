"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./client";
import type { Database } from "./database.types";

/**
 * Listens to changes in the database until the returned function is called. The channel joins only
 * once Realtime knows who is signed in: joined before that, it counts as a visitor, the database
 * refuses its filter and nothing ever arrives.
 */
export function listen(build: (supabase: SupabaseClient<Database>) => RealtimeChannel): () => void {
  const supabase = getSupabaseBrowserClient();
  let channel: RealtimeChannel | null = null;
  let stopped = false;
  void supabase.realtime
    .setAuth()
    // Without a session the channel still joins: what visitors may see stays live for them.
    .catch(() => undefined)
    .then(() => {
      if (stopped) return;
      channel = build(supabase);
      channel.subscribe();
    });
  return () => {
    stopped = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
