"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "@/i18n/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Tables whose changes should show on an open dashboard without anybody pressing reload. */
const tables = [
  "customer_orders",
  "orders",
  "conversations",
  "platform_settings",
  "crm_leads",
  "crm_tasks",
] as const;

/**
 * Keeps the panel live: a new order or message anywhere reads the open page again. Bursts are
 * joined into one read, and a tab in the background waits until it is looked at.
 */
export function AdminLive() {
  const router = useRouter();
  const refresh = useRef(router.refresh);
  useEffect(() => {
    refresh.current = router.refresh;
  });

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let missed = false;
    const bump = () => {
      if (document.hidden) {
        missed = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => refresh.current(), 1200);
    };
    const onShow = () => {
      if (!document.hidden && missed) {
        missed = false;
        bump();
      }
    };
    let channel = supabase.channel("admin-live");
    for (const table of tables) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, bump);
    }
    channel.subscribe();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      void supabase.removeChannel(channel);
    };
  }, []);

  return null;
}
