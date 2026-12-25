"use client";

import { useEffect, useState } from "react";

// How far this computer's clock is from the server's. Learned once from the newest page: a page
// that comes back from the browser's memory is old, and would set the clock back.
let newest = 0;
let skew = 0;

/** The server's time, moving on by itself. The first answer is the page's own, as on the server. */
export function useServerClock(serverNow: number, every = 10_000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (serverNow > newest) {
      newest = serverNow;
      skew = serverNow - Date.now();
    }
    const tick = () => setNow(Date.now() + skew);
    const soon = setTimeout(tick, 0);
    const timer = setInterval(tick, every);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
    };
  }, [serverNow, every]);
  return Math.max(now, serverNow);
}
