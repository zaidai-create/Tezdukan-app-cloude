"use client";

import { cn } from "cn";
import { Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { chime, chimeLate } from "@/lib/chime";
import { readClock } from "./clock";
import type { LiveOrder } from "./schemas";

const KEY = "td-live-sound";
const CHANGED = "td-live-sound-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function isOn() {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}
const isOnServer = () => false;

/**
 * For the screen on the wall: a chime when an order comes in, a lower one when an order becomes
 * late. Off until somebody wants it; browsers need that first tap anyway.
 */
export function LiveSound({
  orders,
  now,
  className,
}: {
  orders: LiveOrder[];
  now: number;
  className?: string;
}) {
  const t = useTranslations("admin.live.sound");
  const on = useSyncExternalStore(subscribe, isOn, isOnServer);
  const known = useRef<{ all: Set<string>; late: Set<string> } | null>(null);

  useEffect(() => {
    const all = new Set(orders.map((order) => order.id));
    const late = new Set(
      orders.filter((order) => readClock(order, now).state === "late").map((order) => order.id),
    );
    const before = known.current;
    known.current = { all, late };
    if (!on || !before) return;
    const isNew = orders.some((order) => order.status === "placed" && !before.all.has(order.id));
    if (isNew) chime();
    else if ([...late].some((id) => before.all.has(id) && !before.late.has(id))) chime(chimeLate);
  }, [orders, now, on]);

  const Icon = on ? Volume2 : VolumeX;
  return (
    <Button
      variant="ghost"
      title={t("hint")}
      aria-pressed={on}
      className={cn(
        // Beside the tabs on a phone there is only room for the sign.
        "rounded-full max-sm:size-12 max-sm:px-0 sm:px-4",
        on ? "glass-chip text-primary-strong" : "glass-well text-ink",
        className,
      )}
      onClick={() => {
        try {
          localStorage.setItem(KEY, on ? "off" : "on");
        } catch {
          // Without storage the switch cannot stay on; the page works all the same.
        }
        window.dispatchEvent(new Event(CHANGED));
        if (!on) chime();
      }}
    >
      <Icon aria-hidden strokeWidth={1.75} />
      <span className="max-sm:sr-only">{t(on ? "on" : "off")}</span>
    </Button>
  );
}
