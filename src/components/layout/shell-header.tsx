import { connection } from "next/server";
import { PlatformBars } from "@/components/platform/platform-bars";
import { ChatUnreadSync } from "@/features/chat/unread";
import { NotificationsLive } from "@/features/notifications/components/notifications-live";
import { scopeOf } from "@/features/notifications/schemas";
import { StorefrontTop } from "@/features/storefront/components/storefront-top";
import { roleHome, type AppRole } from "@/lib/auth/roles";
import { requireRole } from "@/lib/auth/session";
import { getPlatform } from "@/lib/platform/config";
import type { AnnouncementAudience } from "@/lib/platform/schema";
import { MobileHeader } from "./mobile-header";
import { sidebarGroups } from "./nav-config";
import { TopBar } from "./top-bar";

/** Who reads an announcement: bookers and riders belong to a distributor. */
const audienceOf: Record<Exclude<AppRole, "admin">, AnnouncementAudience> = {
  customer: "customer",
  dukandar: "dukandar",
  distributor: "distributor",
  booker: "distributor",
  rider: "distributor",
};

/** Reads the session (request-time), so it always renders inside a Suspense boundary. */
async function ShellHeader({ role, desktopFirst }: { role: AppRole; desktopFirst: boolean }) {
  await connection();
  const [session, { features }] = await Promise.all([
    requireRole(role, roleHome[role]),
    getPlatform(),
  ]);
  const groups = sidebarGroups[role] ?? [];
  const context = session.activeContextId ?? undefined;
  const live = (
    <>
      <NotificationsLive scope={scopeOf(session)} />
      {role === "dukandar" ? <ChatUnreadSync shopId={context} /> : null}
      {role === "distributor" ? <ChatUnreadSync orgId={context} /> : null}
    </>
  );
  // Shoppers get the storefront's own top: where the order goes, then search that stays put.
  if (role === "customer")
    return (
      <>
        {live}
        <StorefrontTop session={session} assistant={features.assistant} />
        <PlatformBars audience="customer" />
      </>
    );
  if (desktopFirst)
    return (
      <>
        <TopBar session={session} groups={groups} />
        {live}
      </>
    );
  return (
    <>
      {live}
      <MobileHeader
        session={session}
        assistant={features.assistant}
        className={groups.length ? "lg:hidden" : undefined}
      />
      {groups.length ? (
        <TopBar session={session} groups={groups} className="hidden lg:flex" />
      ) : null}
      {role === "admin" ? null : <PlatformBars audience={audienceOf[role]} />}
    </>
  );
}

export { ShellHeader };
