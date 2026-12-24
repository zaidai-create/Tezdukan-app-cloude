"use client";

import { useRelativeTime } from "@/hooks/use-relative-time";

/** "5 minutes ago" inside server-rendered lists. */
export function Ago({ value, className }: { value: string; className?: string }) {
  const ago = useRelativeTime(value);
  return (
    <time dateTime={value} className={className}>
      {ago}
    </time>
  );
}
