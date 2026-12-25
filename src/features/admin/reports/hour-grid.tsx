"use client";

import { cn } from "cn";
import { useState } from "react";
import { hourLabel } from "@/features/shop-report/figures";

/**
 * Orders in every hour of the week: the darker, the more. Point, tap or use the arrow keys to
 * read one hour; a table with the same numbers is there for screen readers.
 */
export function HourGrid({
  grid,
  days,
  label,
  idle,
  unit,
}: {
  /** Seven days of 24 hours. */
  grid: number[][];
  /** Their names, long and short. */
  days: { long: string; short: string }[];
  label: string;
  /** Said while nothing is pointed at. */
  idle: string;
  /** The word for what is counted. */
  unit: string;
}) {
  const [at, setAt] = useState<[day: number, hour: number] | null>(null);
  const top = Math.max(...grid.flat(), 1);
  const said =
    at === null
      ? idle
      : `${days[at[0]]?.long ?? ""}, ${hourLabel(at[1])} – ${hourLabel(at[1] + 1)}: ${grid[at[0]]?.[at[1]] ?? 0} ${unit}`;

  const onKeyDown = (event: React.KeyboardEvent) => {
    const move = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
    }[event.key];
    if (!move) return;
    event.preventDefault();
    const [day, hour] = at ?? [0, 0];
    setAt([
      Math.min(6, Math.max(0, day + (move[0] ?? 0))),
      Math.min(23, Math.max(0, hour + (move[1] ?? 0))),
    ]);
  };
  const point = (event: React.PointerEvent) => {
    const cell = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-hour]");
    if (cell) setAt([Number(cell.dataset.day), Number(cell.dataset.hour)]);
  };

  return (
    <div dir="ltr">
      <p aria-live="polite" className="num min-h-6 text-sm font-semibold text-ink">
        {said}
      </p>
      <div
        role="application"
        aria-label={label}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onFocus={() => setAt((now) => now ?? [0, 12])}
        onBlur={() => setAt(null)}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={(event) => event.pointerType === "mouse" && setAt(null)}
        className="mt-2 grid touch-pan-y grid-cols-[auto_repeat(24,minmax(0,1fr))] gap-px rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-0.5"
      >
        {grid.map((hours, day) => [
          <span
            key={`name-${day}`}
            className="flex items-center pe-2 text-xs text-muted"
            aria-hidden
          >
            {days[day]?.short}
          </span>,
          ...hours.map((orders, hour) => (
            <span
              key={`${day}-${hour}`}
              aria-hidden
              data-day={day}
              data-hour={hour}
              className={cn(
                "relative h-7 overflow-hidden rounded-[3px] bg-glass-well sm:h-8 sm:rounded-[5px]",
                at?.[0] === day && at[1] === hour && "ring-2 ring-ink",
              )}
            >
              {orders > 0 ? (
                <span
                  className="absolute inset-0 bg-chart-1"
                  style={{ opacity: 0.16 + 0.84 * (orders / top) }}
                />
              ) : null}
            </span>
          )),
        ])}
        <span aria-hidden />
        {Array.from({ length: 8 }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className="num col-span-3 pt-1 text-xs whitespace-nowrap text-muted"
          >
            {/* Every six hours on a phone, every three where there is room. */}
            <span className={cn(index % 2 === 1 && "max-sm:hidden")}>{hourLabel(index * 3)}</span>
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <tbody>
            {grid.map((hours, day) => (
              <tr key={day}>
                <th scope="row">{days[day]?.long}</th>
                {hours.map((orders, hour) => (
                  <td key={hour}>{`${hourLabel(hour)}: ${orders}`}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
