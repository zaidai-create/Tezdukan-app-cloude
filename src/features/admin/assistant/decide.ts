"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import { finish, freshen } from "../core/freshen";
import type { AdminFailure } from "../core/types";

const doneSchema = z.object({
  status: z.enum(["executed", "planned", "cancelled"]),
  kind: z.string(),
  target: z.record(z.string(), z.unknown()),
  undo: z.uuid().nullish(),
});
export type Decided =
  { ok: true; status: "executed" | "planned" | "cancelled"; undo: string | null } | AdminFailure;

/** The tap on Confirm (or No) of one of Tez's cards. Only the person who asked can make it. */
export async function decide(id: string, yes: boolean): Promise<Decided> {
  await requireRole("admin", "/admin");
  const asked = z.object({ id: z.uuid(), yes: z.boolean() }).safeParse({ id, yes });
  if (!asked.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_confirm", {
    p_id: asked.data.id,
    p_yes: asked.data.yes,
  });
  if (error) return failure(error);
  const done = doneSchema.safeParse(data);
  if (!done.success) return { ok: false, error: "generic", field: null };
  const { status, kind, target, undo } = done.data;
  if (status === "executed") {
    freshen([
      { kind, target: { entity: typeof target.entity === "string" ? target.entity : null } },
    ]);
  }
  if (status !== "cancelled") finish();
  return { ok: true, status, undo: undo ?? null };
}
