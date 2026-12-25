import { cn } from "cn";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { IconTile, type TileColour } from "./panel";

/** How a number moved. Up is not always good (cancelled orders), so the caller says. */
export type Delta = { text: string; way: "up" | "down" | "same"; good?: "up" | "down" };

export function DeltaMark({ delta }: { delta: Delta }) {
  const good = delta.way === "same" ? null : delta.way === (delta.good ?? "up");
  const Icon = delta.way === "down" ? ArrowDownRight : ArrowUpRight;
  return (
    <span
      className={cn(
        "num inline-flex items-center gap-0.5 text-sm font-semibold",
        good === null ? "text-muted" : good ? "text-primary-strong" : "text-danger-ink",
      )}
    >
      {delta.way === "same" ? null : (
        <Icon aria-hidden className="size-4 rtl:-scale-x-100" strokeWidth={2} />
      )}
      {delta.text}
    </span>
  );
}

/** A long figure gets smaller letters on a phone, so nothing of it is cut off. */
const sizeFor = (value: ReactNode) => {
  const letters = typeof value === "string" ? value.length : 0;
  if (letters >= 12) return "text-xl lg:text-[28px]";
  if (letters >= 10) return "text-2xl lg:text-[32px]";
  return "text-[28px] lg:text-[32px]";
};

/** One big number. The unit and the words stay small, so the eye lands on the figure. */
export function Stat({
  label,
  value,
  icon,
  colour,
  delta,
  children,
  href,
  className,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  colour?: TileColour;
  delta?: Delta | null;
  children?: ReactNode;
  href?: string;
  className?: string;
}) {
  const body = (
    <>
      <span className="flex min-h-9 items-center gap-2 text-sm leading-tight font-semibold text-muted">
        {icon ? <IconTile icon={icon} colour={colour} size="sm" /> : null}
        <span className="line-clamp-2 min-w-0">{label}</span>
      </span>
      <span
        className={cn(
          "num mt-2 flex min-h-9 items-center truncate font-heading leading-tight font-bold text-ink lg:min-h-10 ltr:tracking-tight",
          sizeFor(value),
        )}
      >
        <bdi>{value}</bdi>
      </span>
      {delta ? <DeltaMark delta={delta} /> : null}
      {children}
    </>
  );
  const box = cn("glass-panel flex min-w-0 flex-col rounded-xl p-4 lg:p-5", className);
  return href ? (
    <Link
      href={href}
      className={cn(
        box,
        "transition-transform duration-200 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]",
      )}
    >
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** A small figure in a row of figures inside a panel. */
export function MiniStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="num truncate font-heading text-xl font-bold text-ink">{value}</dd>
      {hint ? <dd className="text-sm text-muted">{hint}</dd> : null}
    </div>
  );
}
