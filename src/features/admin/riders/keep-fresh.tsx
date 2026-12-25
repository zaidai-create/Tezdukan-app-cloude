"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "@/i18n/navigation";

/** Riders move without any table telling us, so an open page looks again every few seconds. */
export function KeepFresh({ seconds = 20 }: { seconds?: number }) {
  const router = useRouter();
  const refresh = useRef(router.refresh);
  useEffect(() => {
    refresh.current = router.refresh;
  });
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refresh.current();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds]);
  return null;
}
