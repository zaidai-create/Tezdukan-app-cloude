"use client";

import { cn } from "cn";
import { useState } from "react";
import type * as React from "react";
import { cleanTop, compact } from "../core/scale";

export type Column = {
  key: string;
  /** "Thu · 24/12/2026", for the bubble and the table. */
  label: string;
  /** Under the axis; empty for the ones that would crowd it. */
  tick: string;
  values: number[];
  /** The same values written out. */
  texts: string[];
};

const fills = ["bg-chart-1", "bg-chart-2"] as const;

/**
 * Columns over time, one or two series stacked with a 2px gap. Point, tap or use the arrow
 * keys to read a column; the same numbers are in a table for screen readers.
 */
export function Columns({
  data,
  series,
  label,
  heading,
  money = false,
  empty,
  className,
}: {
  data: Column[];
  series: string[];
  label: string;
  /** Title of the first column of the table ("Day"). */
  heading: string;
  /** Values are paisa: the axis shows rupees. */
  money?: boolean;
  /** Said in place of a chart with nothing in it. */
  empty: string;
  className?: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const totals = data.map((column) => column.values.reduce((sum, value) => sum + value, 0));
  const scale = money ? 100 : 1;
  const top = cleanTop(Math.max(...totals, 0) / scale) * scale;
  const current = at === null ? null : data[at];

  const pick = (element: HTMLElement, clientX: number) => {
    const box = element.getBoundingClientRect();
    let ratio = (clientX - box.left) / box.width;
    if (getComputedStyle(element).direction === "rtl") ratio = 1 - ratio;
    setAt(Math.min(data.length - 1, Math.max(0, Math.floor(ratio * data.length))));
  };

  if (totals.every((total) => total === 0)) {
    return (
      <p
        className={cn(
          "flex min-h-40 flex-1 items-center justify-center text-center text-base text-muted",
          className,
        )}
      >
        {empty}
      </p>
    );
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") return setAt(null);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step =
      event.key === "ArrowRight" ? (rtl ? -1 : 1) : event.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
    if (!step) return;
    event.preventDefault();
    setAt((index) => Math.min(data.length - 1, Math.max(0, (index ?? data.length) + step)));
  };

  return (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-3", className)}>
      {series.length > 1 ? (
        <ul aria-hidden className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
          {series.map((name, index) => (
            <li key={name} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-[3px]", fills[index])} />
              {name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex min-h-56 min-w-0 flex-1 gap-2">
        <div
          aria-hidden
          className="num relative mb-[22px] flex w-9 shrink-0 flex-col justify-between text-end text-xs text-muted"
        >
          <span className="-translate-y-1/2">{compact(top / scale)}</span>
          <span>{compact(top / scale / 2)}</span>
          <span className="translate-y-1/2">{compact(0)}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={1}
            aria-valuemax={data.length}
            aria-valuenow={(at ?? data.length - 1) + 1}
            aria-valuetext={
              current ? `${current.label}: ${current.texts.join(" · ")}` : data.at(-1)?.label
            }
            onKeyDown={onKeyDown}
            onFocus={() => setAt((index) => index ?? data.length - 1)}
            onBlur={() => setAt(null)}
            onPointerMove={(event) => pick(event.currentTarget, event.clientX)}
            onPointerDown={(event) => pick(event.currentTarget, event.clientX)}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setAt(null);
            }}
            className="relative flex min-h-0 flex-1 touch-pan-y rounded-sm border-b border-glass-line outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span aria-hidden className="absolute inset-x-0 top-0 border-t border-glass-line" />
            <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-glass-line" />
            {data.map((column, index) => (
              <div
                key={column.key}
                className={cn(
                  "flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-sm transition-colors duration-150",
                  index === at && "bg-glass-well",
                )}
              >
                {[...column.values.entries()]
                  .reverse()
                  .map(([slot, value]) =>
                    value > 0 ? (
                      <span
                        key={slot}
                        className={cn(
                          "w-[64%] max-w-6",
                          fills[slot],
                          column.values.slice(slot + 1).every((above) => above <= 0) &&
                            "rounded-t-[4px]",
                        )}
                        style={{ height: `${Math.max((value / top) * 100, 0.8)}%` }}
                      />
                    ) : null,
                  )}
              </div>
            ))}
            {current && at !== null ? (
              <Bubble at={at} count={data.length}>
                <span className="num block text-sm font-semibold text-ink">{current.label}</span>
                {series.map((name, index) => (
                  <span key={name} className="flex items-center gap-2 text-sm text-muted">
                    <span className={cn("size-2.5 shrink-0 rounded-[3px]", fills[index])} />
                    <span className="flex-1">{name}</span>
                    <span className="num font-semibold text-ink">{current.texts[index]}</span>
                  </span>
                ))}
              </Bubble>
            ) : null}
          </div>
          <div aria-hidden className="mt-1.5 flex">
            {data.map((column) => (
              <span
                key={column.key}
                className="num flex min-w-0 flex-1 justify-center text-xs whitespace-nowrap text-muted"
              >
                {column.tick}
              </span>
            ))}
          </div>
        </div>
      </div>
      {/* A table ignores the 1px of "sr-only", so its wrapper hides it. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{heading}</th>
              {series.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((column) => (
              <tr key={column.key}>
                <th scope="row">{column.label}</th>
                {column.texts.map((text, index) => (
                  <td key={series[index] ?? index}>{text}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Sits over its column, and turns inward at the two ends so it is never cut. */
function Bubble({ at, count, children }: { at: number; count: number; children: React.ReactNode }) {
  const place = (at + 0.5) / count;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute -top-2 z-10 flex w-max max-w-64 min-w-44 flex-col gap-1 rounded-lg border border-glass-line bg-glass-solid px-3 py-2.5 shadow-float",
        place > 0.25 && place < 0.75 && "-translate-x-1/2 rtl:translate-x-1/2",
        place >= 0.75 && "-translate-x-full rtl:translate-x-full",
      )}
      style={{ insetInlineStart: `${place * 100}%` }}
    >
      {children}
    </span>
  );
}
