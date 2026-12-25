"use client";

import { cn } from "cn";
import { Star } from "lucide-react";
import { haptic } from "@/lib/haptics";

const five = [1, 2, 3, 4, 5] as const;

/** Five big stars to tap. */
export function StarPick({
  value,
  onChange,
  label,
  starLabel,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  /** What one star says, e.g. "4 stars". */
  starLabel: (count: number) => string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex justify-between gap-1">
      {five.map((count) => (
        <button
          key={count}
          type="button"
          role="radio"
          aria-checked={value === count}
          aria-label={starLabel(count)}
          onClick={() => {
            haptic("tap");
            onChange(count);
          }}
          className="flex size-14 items-center justify-center rounded-full transition-transform duration-150 ease-out active:scale-90"
        >
          <Star
            aria-hidden
            className={cn(
              "size-9 transition-colors duration-150",
              count <= value ? "fill-awning text-awning" : "text-border-strong",
            )}
            strokeWidth={1.75}
          />
        </button>
      ))}
    </div>
  );
}

/** The stars somebody gave. */
export function StarRow({
  value,
  label,
  className,
}: {
  value: number;
  label: string;
  className?: string;
}) {
  return (
    <span role="img" aria-label={label} className={cn("flex gap-0.5", className)}>
      {five.map((count) => (
        <Star
          key={count}
          aria-hidden
          className={cn(
            "size-5",
            count <= value ? "fill-awning text-awning" : "text-border-strong",
          )}
        />
      ))}
    </span>
  );
}
