"use client";

import { cn } from "cn";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { useCollapsed } from "@/components/layout/use-collapsed";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Link, usePathname } from "@/i18n/navigation";
import { type AdminNavItem, groupColour, isOpen, navGroupIds, navWord } from "./nav";
import { adminIcons } from "./nav-icons";
import type { Badges } from "./schemas";

type MenuProps = {
  items: AdminNavItem[];
  badges: Badges;
  collapsed?: boolean;
  /** Tighter rows for a pointer (the sidebar); a finger gets taller ones (the phone menu). */
  dense?: boolean;
  onNavigate?: () => void;
};

/** Hangs on the path, which is request data on pages with an id: so it renders in Suspense. */
function AdminMenu(props: MenuProps) {
  return (
    <Suspense fallback={<MenuList {...props} pathname={null} />}>
      <LitMenu {...props} />
    </Suspense>
  );
}

function LitMenu(props: MenuProps) {
  return <MenuList {...props} pathname={usePathname()} />;
}

function MenuList({
  items,
  badges,
  collapsed = false,
  dense = false,
  onNavigate,
  pathname,
}: MenuProps & { pathname: string | null }) {
  const t = useTranslations("admin.nav");
  return (
    <nav
      aria-label={t("label")}
      className={cn("flex flex-col", collapsed ? "gap-2" : dense ? "gap-2.5" : "gap-4")}
    >
      {navGroupIds.map((group) => {
        const own = items.filter((item) => item.group === group);
        if (own.length === 0) return null;
        return (
          <div key={group} className="flex flex-col gap-0.5">
            {collapsed || group === "home" ? null : (
              <p className="px-2 pb-0.5 text-xs font-semibold text-muted">{t(`groups.${group}`)}</p>
            )}
            {own.map((item) => {
              const active = pathname !== null && isOpen(pathname, item.href);
              const Icon = adminIcons[item.id];
              const count = item.badge ? badges[item.badge] : 0;
              const label = t(`items.${navWord(item.id, items)}`);
              const link = (
                <Link
                  key={item.id}
                  href={item.href}
                  prefetch
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-md px-2 font-semibold text-ink outline-none",
                    dense ? "h-9 text-sm" : "h-12 text-base",
                    "transition-colors duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "glass-chip" : "hover:bg-glass-hover",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <span
                    className={cn(
                      "flex shrink-0 items-center justify-center text-on-forest inset-shadow-edge",
                      dense ? "size-[26px] rounded-[8px]" : "size-8 rounded-[10px]",
                      groupColour[group],
                    )}
                  >
                    <Icon aria-hidden className="size-4" strokeWidth={1.75} />
                  </span>
                  <span className={cn("min-w-0 flex-1 truncate", collapsed && "sr-only")}>
                    {label}
                  </span>
                  {count > 0 ? (
                    <span
                      className={cn(
                        "num flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-on-danger",
                        collapsed && "absolute end-1.5 top-0.5 h-4 min-w-4 px-1",
                      )}
                    >
                      {count > 99 ? "99+" : count}
                      <span className="sr-only">{t("waiting")}</span>
                    </span>
                  ) : null}
                </Link>
              );
              return collapsed ? (
                <Tooltip key={item.id}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/** The floating glass sidebar on wide screens; phones get the same menu in a sheet. */
function AdminSidebar({ items, badges }: { items: AdminNavItem[]; badges: Badges }) {
  const t = useTranslations("nav");
  const { collapsed, toggle } = useCollapsed();
  return (
    <aside
      data-collapsed={collapsed}
      className={cn(
        "glass sticky top-3 m-3 me-0 hidden h-[calc(100dvh-24px)] shrink-0 flex-col rounded-2xl transition-[width] duration-200 ease-out lg:flex",
        collapsed ? "w-[72px]" : "w-60",
      )}
    >
      <div
        className={cn("flex h-16 shrink-0 items-center px-4", collapsed && "justify-center px-0")}
      >
        <Link href="/admin" aria-label={t("overview")}>
          {collapsed ? <LogoMark className="size-9" /> : <Logo markClassName="size-9" />}
        </Link>
      </div>
      <div className="flex-1 scrollbar-none overflow-y-auto px-2.5 pb-3">
        <AdminMenu items={items} badges={badges} collapsed={collapsed} dense />
      </div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        className={cn(
          "m-2.5 mt-0 flex h-9 items-center gap-2 rounded-md px-2.5 text-sm font-semibold text-muted transition-colors hover:bg-glass-hover hover:text-ink",
          collapsed && "justify-center px-0",
        )}
      >
        {collapsed ? (
          <PanelLeftOpen aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
        ) : (
          <PanelLeftClose aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
        )}
        <span className={cn(collapsed && "sr-only")}>
          {collapsed ? t("expand") : t("collapse")}
        </span>
      </button>
    </aside>
  );
}

/** Holds the sidebar's place while we find out which desks this person has. */
function AdminSidebarSkeleton() {
  return (
    <div
      aria-hidden
      className="glass sticky top-3 m-3 me-0 hidden h-[calc(100dvh-24px)] w-60 shrink-0 flex-col gap-2 rounded-2xl p-2.5 lg:flex"
    >
      <div className="flex h-12 items-center px-1.5">
        <Logo markClassName="size-9" />
      </div>
      {Array.from({ length: 12 }, (_, index) => (
        <div key={index} className="flex h-9 items-center gap-3 px-2">
          <span className="size-[26px] rounded-[8px] bg-glass-well" />
          <span className="h-3 w-28 rounded-full bg-glass-well" />
        </div>
      ))}
    </div>
  );
}

export { AdminMenu, AdminSidebar, AdminSidebarSkeleton };
