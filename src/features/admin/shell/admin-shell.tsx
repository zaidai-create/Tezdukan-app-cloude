import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { ShellExtras } from "@/components/layout/shell-extras";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { OfflineBanner } from "@/components/states/offline-banner";
import { NotificationsLive } from "@/features/notifications/components/notifications-live";
import { scopeOf } from "@/features/notifications/schemas";
import { getAdminAccess } from "../access";
import { TezSheet } from "../assistant/tez-sheet";
import { LockKeeper } from "../lock/lock-keeper";
import { PinGateProvider } from "../lock/pin-gate";
import { getAdminBadges } from "./data";
import { AdminLive } from "./admin-live";
import { AdminSidebar, AdminSidebarSkeleton } from "./admin-menu";
import { AdminTopBar, AdminTopBarSkeleton } from "./admin-top-bar";
import { adminNav, mayOpen } from "./nav";
import { PrintLight } from "./print-light";

/**
 * The control panel's own shell: glass over "awning light", a floating sidebar and top bar, and
 * only the pages this person's desks allow. `data-admin` turns the shared parts to glass too.
 */
export async function AdminShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("common");
  return (
    <div data-app-shell data-admin className="relative isolate flex min-h-dvh text-ink">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-action px-4 py-3 text-on-action focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
      >
        {t("skipToContent")}
      </a>
      <div aria-hidden className="awning-light" />
      <PinGateProvider>
        <Suspense fallback={<AdminSidebarSkeleton />}>
          <SidebarSlot />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <OfflineBanner />
          <Suspense fallback={<AdminTopBarSkeleton />}>
            <TopBarSlot />
          </Suspense>
          <main id="main" className="flex-1 pb-16">
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <TezSlot />
        </Suspense>
      </PinGateProvider>
      <Suspense fallback={null}>
        <ShellExtras role="admin" ownAssistant />
      </Suspense>
      <InstallPrompt />
      <PrintLight />
    </div>
  );
}

async function TezSlot() {
  const { session, desks } = await getAdminAccess("/admin");
  return <TezSheet name={session.fullName.trim().split(/\s+/)[0] ?? ""} desks={desks} />;
}

async function SidebarSlot() {
  // The lock first: while it is shut there are no numbers to ask for.
  const { desks } = await getAdminAccess("/admin");
  const badges = await getAdminBadges();
  return <AdminSidebar items={adminNav.filter((item) => mayOpen(item, desks))} badges={badges} />;
}

async function TopBarSlot() {
  const { session, desks } = await getAdminAccess("/admin");
  const badges = await getAdminBadges();
  return (
    <>
      <AdminTopBar
        session={session}
        items={adminNav.filter((item) => mayOpen(item, desks))}
        badges={badges}
        desks={desks}
      />
      <NotificationsLive scope={scopeOf(session)} />
      <AdminLive />
      <LockKeeper />
    </>
  );
}
