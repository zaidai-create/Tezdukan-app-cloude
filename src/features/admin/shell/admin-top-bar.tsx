"use client";

import { Menu, Search, Zap } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { useCommandShortcut } from "@/components/layout/command-palette";
import { UserMenu } from "@/components/layout/user-menu";
import { useMunshi } from "@/components/munshi/munshi-store";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { scopeOf } from "@/features/notifications/schemas";
import type { ShellSession } from "@/lib/auth/session-types";
import { LockButton, LockRow } from "../lock/lock-button";
import { AdminMenu } from "./admin-menu";
import { AdminPalette } from "./admin-palette";
import type { AdminNavItem } from "./nav";
import type { Badges } from "./schemas";

/**
 * One floating glass bar: menu (phones), search for anything, the assistant, notifications and
 * the person. Content scrolls under it and fades out instead of being cut.
 */
function AdminTopBar({
  session,
  items,
  badges,
  desks,
}: {
  session: ShellSession;
  items: AdminNavItem[];
  badges: Badges;
  desks: readonly string[];
}) {
  const t = useTranslations();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openMunshi = useMunshi((state) => state.openMunshi);
  useCommandShortcut(openPalette);

  return (
    <header className="pt-safe sticky top-0 z-30 px-3 lg:px-4">
      <div aria-hidden className="glass-fade pointer-events-none absolute inset-x-0 top-0 h-24" />
      <div className="glass relative mt-3 flex h-14 items-center gap-1.5 rounded-full px-1.5 lg:gap-2 lg:ps-2">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={t("nav.openMenu")}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-glass-hover lg:hidden"
        >
          <Menu aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={openPalette}
          className="glass-well flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full px-3.5 text-sm text-muted transition-colors hover:text-ink lg:max-w-md"
        >
          <Search aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />
          <span className="flex-1 truncate text-start">
            <span className="sm:hidden">{t("admin.shell.searchShort")}</span>
            <span className="max-sm:hidden">{t("admin.shell.search")}</span>
          </span>
          <span className="hidden items-center gap-1 lg:flex">
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
        <div className="ms-auto flex shrink-0 items-center gap-0.5 lg:gap-1.5">
          <button
            type="button"
            onClick={() => openMunshi()}
            className="sheen inline-flex h-10 items-center gap-2 rounded-full bg-action px-3 text-sm font-semibold text-on-action shadow-glow inset-shadow-edge transition-colors hover:bg-action-hover lg:px-4"
          >
            <Zap aria-hidden className="size-[18px]" strokeWidth={1.75} />
            <span className="max-sm:sr-only">{t("admin.shell.askTez")}</span>
          </button>
          <LockButton />
          <NotificationBell scope={scopeOf(session)} />
          <UserMenu session={session} />
        </div>
      </div>
      <AdminPalette items={items} desks={desks} open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="end" aria-describedby={undefined}>
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <LogoMark className="size-8" />
              {t("admin.shell.title")}
            </SheetTitle>
          </SheetHeader>
          <SheetBody>
            <AdminMenu items={items} badges={badges} onNavigate={() => setMenuOpen(false)} />
            <LockRow />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </header>
  );
}

function AdminTopBarSkeleton() {
  return (
    <div aria-hidden className="pt-safe sticky top-0 z-30 px-3 lg:px-4">
      <div className="glass mt-3 h-14 rounded-full" />
    </div>
  );
}

export { AdminTopBar, AdminTopBarSkeleton };
