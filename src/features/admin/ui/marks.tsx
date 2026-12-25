import { cn } from "cn";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { linePath } from "../core/scale";

/** The shape of the last days, beside a number that says the rest. Decorative. */
export function Spark({ values, className }: { values: readonly number[]; className?: string }) {
  const line = linePath(values, 100, 28);
  if (!line) return null;
  return (
    <svg
      aria-hidden
      viewBox="-1 -3 102 34"
      preserveAspectRatio="none"
      className={cn("h-9 w-full text-chart-1 rtl:-scale-x-100", className)}
    >
      <path d={`${line} L100 28 L0 28 Z`} fill="currentColor" opacity="0.12" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** A ranking: the name, the number, and a thin bar as long as its share of the first. */
export function BarList({
  label,
  items,
}: {
  label: string;
  items: { key: string; name: string; note?: string; value: number; text: string; href?: string }[];
}) {
  const top = Math.max(...items.map((item) => item.value), 1);
  return (
    <ol aria-label={label} className="flex flex-col gap-1">
      {items.map((item) => {
        const body: ReactNode = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span
                dir="auto"
                className="min-w-0 truncate match-parent text-base font-semibold text-ink"
              >
                {item.name}
              </span>
              <span className="num shrink-0 text-base font-semibold text-ink">{item.text}</span>
            </span>
            {item.note ? <span className="block text-sm text-muted">{item.note}</span> : null}
            <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-glass-well">
              <span
                className="block h-full rounded-full bg-chart-1"
                style={{ width: `${Math.max((item.value / top) * 100, item.value > 0 ? 2 : 0)}%` }}
              />
            </span>
          </>
        );
        return (
          <li key={item.key}>
            {item.href ? (
              <Link
                href={item.href}
                className="block rounded-md px-2 py-2 transition-colors outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                {body}
              </Link>
            ) : (
              <div className="px-2 py-2">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A green dot that says the page keeps itself up to date. */
export function LiveDot({ label }: { label: string }) {
  return (
    <span className="glass-well inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold text-ink">
      <span aria-hidden className="relative flex size-2.5">
        <span className="absolute inset-0 animate-ping rounded-full bg-mint opacity-60 motion-reduce:hidden" />
        <span className="relative size-2.5 rounded-full bg-mint" />
      </span>
      {label}
    </span>
  );
}
