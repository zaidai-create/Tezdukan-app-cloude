"use client";

import { cn } from "cn";
import { useEffect, useRef } from "react";
import { Link } from "@/i18n/navigation";

export type Segment = {
  href: string;
  label: string;
  active: boolean;
  count?: number;
  /** A count that is waiting for someone, not just a total. */
  alert?: boolean;
};

const segment =
  "relative flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors duration-150 ease-out outline-none after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring";

/** Segmented links: each view has its own address, so Back and sharing work. */
export function Segments({
  label,
  items,
  className,
}: {
  label: string;
  items: Segment[];
  className?: string;
}) {
  const bar = useRef<HTMLElement>(null);
  const active = items.find((item) => item.active)?.href;
  // On a phone the row scrolls: bring the chosen one into view without moving the page.
  useEffect(() => {
    const row = bar.current;
    const chosen = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !chosen || row.scrollWidth <= row.clientWidth) return;
    const offset = chosen.getBoundingClientRect().left - row.getBoundingClientRect().left;
    row.scrollBy({ left: offset - (row.clientWidth - chosen.offsetWidth) / 2 });
  }, [active]);

  return (
    <nav
      ref={bar}
      aria-label={label}
      className={cn(
        "glass-well flex w-fit max-w-full scrollbar-none gap-0.5 overflow-x-auto rounded-full p-1",
        className,
      )}
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "page" : undefined}
          className={cn(segment, item.active ? "glass-chip text-ink" : "text-muted hover:text-ink")}
        >
          {item.label}
          {item.count !== undefined && (item.count > 0 || !item.alert) ? (
            <span
              className={cn(
                "num rounded-full px-1.5 text-xs leading-5",
                item.alert
                  ? "bg-danger font-bold text-on-danger"
                  : "bg-glass-well font-semibold text-muted",
              )}
            >
              {item.count}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

/** The same look for a choice inside a form. */
export function SegmentChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: {
  label: string;
  /** `mark` puts a green dot beside a choice that already holds something. */
  options: readonly { value: T; label: string; mark?: boolean }[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "glass-well flex w-fit max-w-full scrollbar-none gap-0.5 overflow-x-auto rounded-full p-1",
        disabled && "opacity-50",
        className,
      )}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            segment,
            option.value === value ? "glass-chip text-ink" : "text-muted hover:text-ink",
          )}
        >
          {option.label}
          {option.mark ? (
            <span aria-hidden className="size-1.5 rounded-full bg-primary-strong" />
          ) : null}
        </button>
      ))}
    </div>
  );
}
