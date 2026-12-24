"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "td_sidebar_collapsed";
const listeners = new Set<() => void>();

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false; // Storage unavailable (private mode): start expanded.
  }
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    // The preference just won't persist.
  }
  for (const listener of listeners) listener();
}

/** Whether the sidebar is folded to icons; remembered on this device. */
export function useCollapsed() {
  const collapsed = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readCollapsed,
    () => false,
  );
  return { collapsed, toggle: () => writeCollapsed(!collapsed) };
}
