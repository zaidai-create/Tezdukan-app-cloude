import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PATH_HEADER } from "@/lib/auth/roles";
import { requireRole, requireSession } from "@/lib/auth/session";
import type { ShellSession } from "@/lib/auth/session-types";
import { getMyAccess } from "@/lib/platform/config";
import { type Desk, lookUpDesks } from "./desks";
import { lockHref } from "./lock/state";

export type AdminAccess = { session: ShellSession; desks: readonly string[]; owner: boolean };

/**
 * The signed-in team member and their desks. Every control panel page starts here, and goes to
 * the lock screen while the panel is shut on this device. The database refuses on its own too.
 */
export async function getAdminAccess(returnTo: string): Promise<AdminAccess> {
  await connection();
  // The lock comes before the switch to the admin role: two hand-offs in a row would leave the
  // router waiting on the page it came from.
  const [, access] = await Promise.all([requireSession(), getMyAccess()]);
  if (access.team && !access.open) {
    redirect(lockHref((await headers()).get(PATH_HEADER) ?? returnTo));
  }
  const session = await requireRole("admin", returnTo);
  return { session, desks: access.desks, owner: access.desks.includes("team") };
}

export const hasDesk = (access: Pick<AdminAccess, "desks">, ...wanted: Desk[]): boolean =>
  wanted.some((desk) => access.desks.includes(desk));

/** May look any dukan, company, person or order up. To change one takes the desk it belongs to. */
export const mayLookUp = (access: Pick<AdminAccess, "desks">): boolean =>
  hasDesk(access, ...lookUpDesks);
