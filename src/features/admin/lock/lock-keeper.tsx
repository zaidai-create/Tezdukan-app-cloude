"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { askLock, cover, leavePanel } from "./client";
import { type LockState, lockWait } from "./state";

const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
/** Tell the database at most this often that somebody is there. */
const TELL_EVERY = 45_000;
const WARN_BEFORE = 60_000;

/**
 * Keeps the panel open while somebody uses it, and leaves for the lock screen when nobody does.
 * The database closes on its own clock whatever happens here; this takes what is on the screen
 * away at the same moment.
 */
export function LockKeeper() {
  const t = useTranslations("admin.lock");
  const soon = useRef(t("soon"));

  useEffect(() => {
    let closesAt = Number.POSITIVE_INFINITY;
    let told = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const leave = () => {
      stopped = true;
      void leavePanel();
    };

    const plan = (state: LockState) => {
      if (state.step !== "open") {
        leave();
        return;
      }
      const left = lockWait(state, state.open_until);
      closesAt = Date.now() + left;
      toast.dismiss("lock-soon");
      clearTimeout(timer);
      timer = setTimeout(warn, Math.max(0, left - WARN_BEFORE));
    };

    const warn = () => {
      if (stopped) return;
      toast.warning(soon.current, { id: "lock-soon", duration: WARN_BEFORE });
      clearTimeout(timer);
      timer = setTimeout(() => void check(), Math.max(0, closesAt - Date.now()) + 300);
    };

    /** Another tab may have kept the panel open, so ask before leaving. */
    const check = async () => {
      if (stopped) return;
      const state = await askLock("admin_lock").catch(() => null);
      if (stopped) return;
      if (state) plan(state);
      // Nobody answers and the time is over: better a locked panel than an open one.
      else if (Date.now() >= closesAt) leave();
    };

    const tell = async () => {
      told = Date.now();
      const state = await askLock("admin_touch").catch(() => null);
      if (state && !stopped) plan(state);
    };

    const onSign = () => {
      if (stopped || document.hidden) return;
      if (Date.now() - told > TELL_EVERY) void tell();
    };
    const onShow = () => {
      if (stopped || document.hidden) return;
      // Back at a computer that slept: hide what was open before asking.
      if (Date.now() >= closesAt) cover(true);
      void check().then(() => (stopped ? null : cover(false)));
    };
    // "Back" may bring a page from before the lock out of the browser's memory: load it anew.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      cover(true);
      window.location.reload();
    };

    void tell();
    for (const sign of signs) window.addEventListener(sign, onSign, { passive: true });
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const sign of signs) window.removeEventListener(sign, onSign);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return null;
}
