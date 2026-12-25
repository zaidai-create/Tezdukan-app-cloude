"use client";

import { clearPrivateCaches } from "@/lib/pwa/caches";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { lockHref, type LockState, lockStateSchema } from "./state";

/** Asks the database about the lock (or for a little more time). Null when it cannot be reached. */
export async function askLock(
  what: "admin_lock" | "admin_touch" | "admin_lock_now",
): Promise<LockState | null> {
  const { data, error } = await getSupabaseBrowserClient().rpc(what);
  return error ? null : (lockStateSchema.safeParse(data).data ?? null);
}

/** Takes the page off the screen at once, or brings it back. */
export function cover(on: boolean): void {
  document.body.style.visibility = on ? "hidden" : "";
}

/**
 * Off to the lock screen. A real page load on purpose: it drops everything this tab still holds in
 * memory, and the copies kept for offline go too.
 */
export async function leavePanel(): Promise<void> {
  cover(true);
  await clearPrivateCaches();
  window.location.replace(lockHref(`${window.location.pathname}${window.location.search}`));
}
