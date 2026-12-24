import "server-only";
import { connection } from "next/server";
import { requireRole } from "@/lib/auth/session";
import type { ShellSession } from "@/lib/auth/session-types";
import { getMyAccess } from "@/lib/platform/config";
import { type Desk, lookUpDesks } from "./desks";

export type AdminAccess = { session: ShellSession; desks: readonly string[]; owner: boolean };

/** The signed-in team member and their desks. Every control panel page starts here. */
export async function getAdminAccess(returnTo: string): Promise<AdminAccess> {
  await connection();
  const [session, access] = await Promise.all([requireRole("admin", returnTo), getMyAccess()]);
  return { session, desks: access.desks, owner: access.desks.includes("team") };
}

export const hasDesk = (access: Pick<AdminAccess, "desks">, ...wanted: Desk[]): boolean =>
  wanted.some((desk) => access.desks.includes(desk));

/** May look any dukan, company, person or order up. To change one takes the desk it belongs to. */
export const mayLookUp = (access: Pick<AdminAccess, "desks">): boolean =>
  hasDesk(access, ...lookUpDesks);
