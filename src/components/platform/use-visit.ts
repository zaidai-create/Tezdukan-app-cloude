"use client";

import { useEffect } from "react";
import { appKind, installedVersion } from "@/lib/pwa/app-kind";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Coming back after a glance at another app is the same visit. */
const AGAIN_AFTER = 30 * 60_000;
/** The first screen comes first. */
const WAIT = 4000;

/** Tells the server that somebody opened the app: which day and on what, never which pages. */
export function useVisit() {
  useEffect(() => {
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hello = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < AGAIN_AFTER) return;
      last = Date.now();
      clearTimeout(timer);
      timer = setTimeout(() => {
        const kind = appKind();
        const version = kind === "android" ? installedVersion() : 0;
        void getSupabaseBrowserClient()
          .rpc("note_visit", {
            p_platform: kind,
            ...(version > 0 ? { p_app_version: version } : {}),
          })
          // A missed count is not worth a word to anybody.
          .then(undefined, () => undefined);
      }, WAIT);
    };
    hello();
    document.addEventListener("visibilitychange", hello);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hello);
    };
  }, []);
}
