import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { RoleHome } from "@/features/home/role-home";
import { NotificationPrompt } from "@/features/notifications/components/notification-prompt";
import { requireRole } from "@/lib/auth/session";
import { getRiderHome } from "./data";
import { RiderToday } from "./today";

/** TezDukan's own riders get their working day here; a distributor's rider keeps the old home. */
export function RiderHomePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5" aria-hidden>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-22 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </div>
      }
    >
      <Content />
    </Suspense>
  );
}

async function Content() {
  await connection();
  const session = await requireRole("rider", "/rider");
  const home = session.activeContextId === null ? await getRiderHome() : null;
  if (!home) return <RoleHome role="rider" />;
  return (
    <>
      <RiderToday initial={home} />
      <div className="mx-auto w-full max-w-2xl px-4 pb-5">
        <NotificationPrompt audience="rider" />
      </div>
    </>
  );
}
