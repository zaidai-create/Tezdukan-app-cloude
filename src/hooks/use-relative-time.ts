"use client";

import { useNow, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { formatDateTime } from "@/lib/format";
import { relativeTime } from "@/lib/relative-time";

const noop = () => () => {};

/** "2 minutes ago" for a moment, in the words of the reader's language. */
export function useRelativeWords(): (value: Date, now: Date) => string {
  const t = useTranslations("relative");
  return (value, now) => {
    const time = relativeTime(value, now);
    return time.side === "now" ? t("now") : t(`${time.side}.${time.unit}`, { count: time.count });
  };
}

/**
 * "2 minutes ago", kept fresh. The server and the first client render show the exact time
 * instead: "now" differs between the two, and relative text would not hydrate.
 */
export function useRelativeTime(value: string | Date | null): string {
  const words = useRelativeWords();
  const now = useNow({ updateInterval: 30_000 });
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  if (value === null) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  return hydrated ? words(date, now) : `\u2066${formatDateTime(date)}\u2069`;
}
