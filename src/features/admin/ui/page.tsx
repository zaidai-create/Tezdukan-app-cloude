import { cn } from "cn";
import { ChevronLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";

/** The frame of every control panel page: a large title, its actions, then the content. */
export function AdminPage({
  title,
  hint,
  back,
  lead,
  tags,
  actions,
  children,
  printsItself = false,
  className,
}: {
  title: ReactNode;
  hint?: ReactNode;
  back?: { href: string; label: string };
  /** A picture before the title, on a page about one thing. */
  lead?: ReactNode;
  /** Status and other marks under the title. */
  tags?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** The content has a heading of its own on paper (a statement), so this one stays off it. */
  printsItself?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-3 pt-6 sm:px-4 lg:px-6 lg:pt-8 print:max-w-none print:p-0",
        className,
      )}
    >
      <header
        className={cn(
          "flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-1",
          printsItself && "print:hidden",
        )}
      >
        <div className="min-w-0">
          {back ? (
            <Link
              href={back.href}
              className="-ms-1.5 mb-1 inline-flex h-10 items-center gap-0.5 rounded-full pe-3 text-sm font-semibold text-primary-strong hover:bg-glass-hover print:hidden"
            >
              <ChevronLeft aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
              {back.label}
            </Link>
          ) : null}
          <div className="flex items-center gap-4">
            {lead}
            <div className="min-w-0">
              <h1
                className={cn(
                  "font-heading font-bold text-balance text-ink ltr:tracking-tight",
                  lead ? "text-2xl lg:text-3xl" : "text-3xl lg:text-4xl",
                )}
              >
                {title}
              </h1>
              {hint ? <p className="mt-1.5 max-w-2xl text-base text-muted">{hint}</p> : null}
              {tags ? <div className="mt-2 flex flex-wrap items-center gap-2">{tags}</div> : null}
            </div>
          </div>
        </div>
        {actions ? (
          // On a phone several buttons share the row; one alone keeps its own width.
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:not-only:grow print:hidden">
            {actions}
          </div>
        ) : null}
      </header>
      {children}
    </div>
  );
}

/** The same frame while the content loads. `tiles` and `rows` match what is coming. */
export function AdminPageSkeleton({ tiles = 0, rows = 8 }: { tiles?: number; rows?: number }) {
  return (
    <div
      aria-hidden
      className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-3 pt-6 sm:px-4 lg:px-6 lg:pt-8"
    >
      <div className="flex flex-col gap-2 px-1">
        <Skeleton className="h-10 w-56 rounded-md" />
        <Skeleton className="h-5 w-80 max-w-full rounded-md" />
      </div>
      {tiles > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: tiles }, (_, index) => (
            <div key={index} className="glass-panel h-32 rounded-xl" />
          ))}
        </div>
      ) : null}
      <div className="glass-panel flex flex-col divide-y divide-glass-line rounded-xl">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex h-16 items-center gap-3 px-4">
            <Skeleton className="size-10 rounded-md" />
            <Skeleton className="h-4 w-40 rounded-sm" />
            <Skeleton className="ms-auto h-4 w-20 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Someone followed a link to a page their desks do not include. */
export async function NotYourDesk() {
  const t = await getTranslations("admin.noDesk");
  return (
    <AdminPage title={t("title")} hint={t("body")}>
      <Link
        href="/admin"
        className="glass-chip inline-flex h-12 w-fit items-center rounded-md px-5 font-semibold text-ink"
      >
        {t("back")}
      </Link>
    </AdminPage>
  );
}
