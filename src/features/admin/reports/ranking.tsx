import { cn } from "cn";
import type { ReactNode } from "react";
import { ProductImage } from "@/components/commerce/product-image";
import { storageUrl } from "@/features/ordering/images";
import { Link } from "@/i18n/navigation";

export type Rank = {
  key: string;
  name: string;
  note?: ReactNode;
  href?: string;
  /** A product's photo. Left out for everything else. */
  picture?: string | null;
  /** The bar is as long as this one's share of the biggest. */
  value: number;
  /** The columns between the name and the main figure, on a wide screen and on paper. */
  side: string[];
  main: string;
  /** Under the main figure on a phone, in place of those columns. */
  short: string;
};

/** Kept whole so Tailwind sees them: by how many columns there are beside the name. */
const grids: Record<number, string> = {
  1: "lg:grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,2.6fr)_minmax(0,1fr)_minmax(0,1fr)]",
  2: "lg:grid-cols-[minmax(0,2.4fr)_repeat(3,minmax(0,1fr))] print:grid-cols-[minmax(0,2.4fr)_repeat(3,minmax(0,1fr))]",
  3: "lg:grid-cols-[minmax(0,2.2fr)_repeat(4,minmax(0,1fr))] print:grid-cols-[minmax(0,2.2fr)_repeat(4,minmax(0,1fr))]",
};

/** A league table: the name with a bar for its share, and the figures in columns. */
export function Ranking({
  label,
  heads,
  ranks,
  numbered = true,
}: {
  label: string;
  /** Over the name, over each side column, over the main figure. */
  heads: string[];
  ranks: Rank[];
  numbered?: boolean;
}) {
  const top = Math.max(...ranks.map((rank) => rank.value), 1);
  const grid = grids[heads.length - 2] ?? "";
  return (
    <div>
      <div
        aria-hidden
        className={cn(
          "hidden gap-x-5 border-t border-glass-line px-5 py-2.5 text-sm font-semibold text-muted lg:grid print:grid",
          grid,
        )}
      >
        {heads.map((head, index) => (
          <span key={head} className={cn("truncate", index > 0 && "text-end")}>
            {head}
          </span>
        ))}
      </div>
      <ol
        aria-label={label}
        className="flex flex-col divide-y divide-glass-line border-t border-glass-line"
      >
        {ranks.map((rank, index) => {
          const name = (
            <span
              dir="auto"
              className="block truncate match-parent text-base font-semibold text-ink"
            >
              {rank.name}
            </span>
          );
          return (
            <li
              key={rank.key}
              className={cn(
                "relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 lg:gap-x-5 lg:px-5 print:gap-x-5",
                rank.href && "transition-colors duration-150 hover:bg-glass-hover",
                grid,
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                {numbered ? (
                  <span className="num w-6 shrink-0 text-end text-sm text-muted">{index + 1}</span>
                ) : null}
                {rank.picture === undefined ? null : (
                  <span className="size-10 shrink-0 overflow-hidden rounded-md">
                    <ProductImage src={storageUrl(rank.picture)} alt="" sizes="40px" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {rank.href ? (
                    <Link
                      href={rank.href}
                      className="block outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                    >
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                  {rank.note ? (
                    <span className="block truncate text-sm text-muted">{rank.note}</span>
                  ) : null}
                  <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-glass-well">
                    <span
                      className="block h-full rounded-full bg-chart-1"
                      style={{
                        width: `${rank.value > 0 ? Math.max((rank.value / top) * 100, 1.5) : 0}%`,
                      }}
                    />
                  </span>
                </div>
              </div>
              {rank.side.map((text, column) => (
                <span
                  key={heads[column + 1]}
                  className="num hidden text-end text-base text-ink lg:block print:block"
                >
                  <span className="sr-only">{`${heads[column + 1]}: `}</span>
                  {text}
                </span>
              ))}
              <span className="text-end">
                <span className="num block text-base font-semibold text-ink">{rank.main}</span>
                <span className="num block text-sm text-muted lg:hidden print:hidden">
                  {rank.short}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
