import { cn } from "cn";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { hrefWith, type Params } from "../core/params";

/**
 * Long lists: columns on a wide screen, a stacked row on a phone. Every cell names itself, so
 * the column titles are hidden from screen readers.
 */
export function ListPanel({
  label,
  columns,
  titles,
  children,
  footer,
}: {
  label: string;
  /** The grid template, as a class (kept whole so Tailwind sees it). */
  columns: string;
  titles: { label: string; end?: boolean }[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="glass-panel overflow-hidden rounded-xl">
      <div
        aria-hidden
        className={cn(
          "hidden items-center gap-4 border-b border-glass-line px-5 py-2.5 text-sm font-semibold text-muted lg:grid",
          columns,
        )}
      >
        {titles.map((title, index) => (
          <span key={`${title.label}-${index}`} className={cn("truncate", title.end && "text-end")}>
            {title.label}
          </span>
        ))}
      </div>
      <ul aria-label={label} className="flex flex-col divide-y divide-glass-line">
        {children}
      </ul>
      {footer}
    </div>
  );
}

/** A row that opens something. The whole row is the link. */
export function ListRow({
  href,
  columns,
  children,
  className,
}: {
  href: string;
  columns: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className={cn(
          "grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 outline-none hover:bg-glass-hover focus-visible:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-5",
          columns,
          className,
        )}
      >
        {children}
      </Link>
    </li>
  );
}

/** A row with its own controls inside, so it is not a link itself. */
export function PlainRow({
  columns,
  children,
  className,
}: {
  columns: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <li
      className={cn(
        "relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 has-[[data-row]]:hover:bg-glass-hover lg:px-5",
        columns,
        className,
      )}
    >
      {children}
    </li>
  );
}

/**
 * The name in a PlainRow that opens its page. The whole row is its target; the row's own
 * controls sit above it (`relative z-10`).
 */
export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      data-row=""
      className="block min-w-0 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
    >
      {children}
    </Link>
  );
}

/** Nothing matches, or nothing is here yet. */
export function NothingHere({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}
    >
      <span className="glass-well mb-4 flex size-14 items-center justify-center rounded-full text-muted">
        <Icon aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <p className="font-heading text-lg font-semibold text-ink">{title}</p>
      {hint ? <p className="mt-1 max-w-md text-base text-muted">{hint}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** "41 to 80 of 312" with Previous and Next. Shown only when there is more than one page. */
export async function Pager({
  path,
  params,
  page,
  size,
  total,
}: {
  path: string;
  params: Params;
  page: number;
  size: number;
  total: number;
}) {
  if (total <= size) return null;
  const t = await getTranslations("admin.list");
  const last = Math.ceil(total / size);
  const button =
    "inline-flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-glass-hover aria-disabled:pointer-events-none aria-disabled:opacity-35";
  return (
    <nav
      aria-label={t("pages")}
      className="flex items-center justify-between gap-3 border-t border-glass-line px-4 py-2 lg:px-5"
    >
      <p className="num text-sm text-muted">
        {t("range", {
          from: formatNumber((page - 1) * size + 1),
          to: formatNumber(Math.min(page * size, total)),
          total: formatNumber(total),
        })}
      </p>
      <div className="flex items-center gap-1">
        <Link
          href={hrefWith(path, params, { page: page > 2 ? page - 1 : null })}
          aria-disabled={page <= 1}
          aria-label={t("previous")}
          className={button}
        >
          <ChevronLeft aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
        </Link>
        <Link
          href={hrefWith(path, params, { page: Math.min(page + 1, last) })}
          aria-disabled={page >= last}
          aria-label={t("next")}
          className={button}
        >
          <ChevronRight aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
        </Link>
      </div>
    </nav>
  );
}
