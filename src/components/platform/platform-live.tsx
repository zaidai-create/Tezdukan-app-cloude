"use client";

import { useEffect, useRef } from "react";
import { useMunshi } from "@/components/munshi/munshi-store";
import { rememberLaunchAd } from "@/features/launch-ad/boot";
import { useRouter } from "@/i18n/navigation";
import { listen } from "@/lib/supabase/live";
import { useVisit } from "./use-visit";

/**
 * Keeps an open app in step with the control panel: when the team saves a setting, the screen
 * reads itself again. Everyone hears it at the same moment, so each waits a random few seconds
 * first and the servers are not all asked at once.
 */
export function PlatformLive({
  launchAd,
  assistant,
  spreadMs = 3000,
}: {
  launchAd: boolean;
  assistant: boolean;
  spreadMs?: number;
}) {
  const router = useRouter();
  const refresh = useRef(router.refresh);
  useEffect(() => {
    refresh.current = router.refresh;
  });

  useVisit();
  useEffect(() => rememberLaunchAd(launchAd), [launchAd]);
  useEffect(() => useMunshi.setState({ available: assistant }), [assistant]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = listen((supabase) =>
      supabase
        .channel("platform-settings")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "platform_settings" },
          () => {
            clearTimeout(timer);
            timer = setTimeout(() => refresh.current(), Math.random() * spreadMs);
          },
        ),
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [spreadMs]);

  return null;
}
