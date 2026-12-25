"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export type PlaceState = "waiting" | "sent" | "denied" | "failed";

/** Metres between two places; plenty for "has the rider moved". */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6_371_000;
}

const EVERY_MS = 45_000;
const LEAST_MS = 8_000;
const MOVED_M = 40;

/**
 * Sends the rider's place while on duty and never otherwise: after 40 metres, or every 45
 * seconds when standing still, so the team knows the phone is alive. The database refuses it off
 * duty, and forgets the last one when the day ends.
 */
export function useSendPlace(onDuty: boolean): PlaceState {
  const [state, setState] = useState<PlaceState>("waiting");
  useEffect(() => {
    if (!onDuty || !("geolocation" in navigator)) return;
    let last: { lat: number; lng: number; at: number } | null = null;
    let here: { lat: number; lng: number } | null = null;
    let sending = false;
    const send = async () => {
      if (!here || sending) return;
      const now = Date.now();
      if (last && now - last.at < LEAST_MS) return;
      if (last && now - last.at < EVERY_MS && metres(last, here) < MOVED_M) return;
      const place = here;
      sending = true;
      try {
        const { error } = await getSupabaseBrowserClient().rpc("rider_spot", {
          p_lat: place.lat,
          p_lng: place.lng,
        });
        if (!error) {
          last = { ...place, at: now };
          setState("sent");
        }
      } catch {
        // No network on the road is ordinary: the next place goes out by itself.
      } finally {
        sending = false;
      }
    };
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        here = { lat: coords.latitude, lng: coords.longitude };
        void send();
      },
      (error) => setState(error.code === error.PERMISSION_DENIED ? "denied" : "failed"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    const timer = setInterval(() => void send(), EVERY_MS);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
    };
  }, [onDuty]);
  return onDuty ? state : "waiting";
}

/** Keeps the screen on while an order is carried: a dark phone stops telling its place. */
export function useScreenOn(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.hidden) return;
      navigator.wakeLock
        .request("screen")
        .then((given) => {
          if (over) void given.release();
          else lock = given;
        })
        // A low battery refuses it; nothing else depends on it.
        .catch(() => undefined);
    };
    hold();
    // The phone lets go of it whenever the app is put away.
    document.addEventListener("visibilitychange", hold);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [active]);
}
