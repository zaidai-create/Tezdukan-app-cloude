import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** One of the app's aisle colours, for the small icon tiles that mark a place. */
export type TileColour = "green" | "amber" | "brick" | "teal" | "plum" | "ocean";

const tiles: Record<TileColour, string> = {
  green: "bg-aisle-green",
  amber: "bg-aisle-amber",
  brick: "bg-aisle-brick",
  teal: "bg-aisle-teal",
  plum: "bg-aisle-plum",
  ocean: "bg-aisle-ocean",
};

export function IconTile({
  icon: Icon,
  colour = "green",
  size = "md",
}: {
  icon: LucideIcon;
  colour?: TileColour;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center text-on-forest inset-shadow-edge",
        tiles[colour],
        size === "sm" && "size-7 rounded-[9px] [&_svg]:size-4",
        size === "md" && "size-9 rounded-[11px] [&_svg]:size-5",
        size === "lg" && "size-12 rounded-lg [&_svg]:size-6",
      )}
    >
      <Icon strokeWidth={1.75} />
    </span>
  );
}

/** A sheet of glass with an optional heading. `flush` lets rows run to its edges. */
export function Panel({
  id,
  title,
  hint,
  icon,
  colour,
  action,
  children,
  flush = false,
  className,
}: {
  id?: string;
  title?: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  colour?: TileColour;
  action?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section
      id={id}
      // Jumps from the search land below the floating bar.
      className={cn("glass-panel flex min-w-0 scroll-mt-24 flex-col rounded-xl", className)}
    >
      {title ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-4 lg:px-5",
            children ? "pb-3" : "pb-4",
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            {icon ? <IconTile icon={icon} colour={colour} /> : null}
            <div className="min-w-0">
              <h2 className="font-heading text-lg font-semibold text-ink">{title}</h2>
              {hint ? <p className="text-sm text-muted">{hint}</p> : null}
            </div>
          </div>
          {action}
        </div>
      ) : null}
      {children ? (
        <div className={cn("flex min-w-0 flex-1 flex-col", !flush && "p-4 pt-0 lg:px-5 lg:pb-5")}>
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** Rows between hairlines, like the settings of a phone. */
export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col divide-y divide-glass-line border-t border-glass-line",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A label and what it means at the start; the control or the value at the end. */
export function Row({
  icon,
  colour,
  label,
  hint,
  htmlFor,
  children,
  stack = false,
  className,
}: {
  icon?: LucideIcon;
  colour?: TileColour;
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
  /** Put the control under the words (long boxes, three languages). */
  stack?: boolean;
  className?: string;
}) {
  const words = (
    <span className="min-w-0 flex-1">
      <span className="block text-base font-semibold text-ink">{label}</span>
      {hint ? <span className="block text-sm text-pretty text-muted">{hint}</span> : null}
    </span>
  );
  return (
    <div
      className={cn(
        "flex min-h-16 gap-3 px-4 py-3 lg:px-5",
        stack ? "flex-col" : "items-center",
        className,
      )}
    >
      <div className={cn("flex min-w-0 items-center gap-3", !stack && "flex-1")}>
        {icon ? <IconTile icon={icon} colour={colour} size="sm" /> : null}
        {htmlFor ? (
          <label htmlFor={htmlFor} className="flex min-w-0 flex-1 cursor-pointer">
            {words}
          </label>
        ) : (
          words
        )}
      </div>
      {children}
    </div>
  );
}

/** Name and value pairs: phone, address, tax number. Empty ones say so. */
export function Facts({
  items,
  empty,
  className,
}: {
  /** `wide` gives a long one (an address) the whole line. */
  items: { label: string; value: ReactNode; wide?: boolean }[];
  empty: string;
  className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-5 gap-y-4", className)}>
      {items.map((item) => (
        <div key={item.label} className={cn("min-w-0", item.wide && "col-span-2")}>
          <dt className="text-sm text-muted">{item.label}</dt>
          <dd className="text-base font-semibold break-words text-ink">
            {item.value === null || item.value === undefined || item.value === "" ? (
              <span className="font-normal text-muted">{empty}</span>
            ) : (
              item.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
