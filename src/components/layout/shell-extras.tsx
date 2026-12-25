import { MunshiFab } from "@/components/munshi/munshi-fab";
import { MunshiSheet } from "@/components/munshi/munshi-sheet";
import { PlatformLive } from "@/components/platform/platform-live";
import { AppUpdatePrompt } from "@/components/pwa/app-update-prompt";
import type { AppRole } from "@/lib/auth/roles";
import { getShellSession } from "@/lib/auth/session";
import { getPlatform } from "@/lib/platform/config";
import { getAndroidRelease } from "@/lib/platform/contact";

/**
 * The parts of the shell that depend on who is signed in and on the team's switches: Tez (who
 * greets by first name), the "update the app" card and the live link to the control panel.
 * Request data, so it streams in behind the static shell.
 */
export async function ShellExtras({
  role,
  fabClassName,
  ownAssistant = false,
}: {
  role: AppRole;
  fabClassName?: string;
  /** The control panel brings its own Tez. */
  ownAssistant?: boolean;
}) {
  const [session, { features }, release] = await Promise.all([
    getShellSession(),
    getPlatform(),
    getAndroidRelease(),
  ]);
  const firstName = session?.fullName.trim().split(/\s+/)[0] ?? "";
  // The team keeps its assistant even while it is switched off for everyone else.
  const assistant = features.assistant || role === "admin";
  return (
    <>
      {assistant && !ownAssistant ? (
        <>
          <MunshiFab className={fabClassName} />
          <MunshiSheet role={role} name={firstName} />
        </>
      ) : null}
      <AppUpdatePrompt release={release} />
      {session ? <PlatformLive launchAd={features.launch_ad} assistant={assistant} /> : null}
    </>
  );
}
