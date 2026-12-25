"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { activitySchema } from "../activity/data";
import { failure } from "../core/failure";
import type { AdminFailure } from "../core/types";
import { type Seat, seatSchema } from "./schemas";

const answerSchema = z.object({ id: z.uuid() });

/** Puts someone on the team, changes their desks, or takes them off. Owners only. */
export async function setSeat(
  input: Seat,
): Promise<{ ok: true; undo: string | null } | AdminFailure> {
  await requireRole("admin", "/admin/team");
  const parsed = seatSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const { phone, role, desks } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_set_team", {
    p_phone: phone,
    p_role: role,
    p_desks: role === "staff" ? desks : undefined,
  });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();

  // The line it wrote in the log is what Undo takes back.
  const person = answerSchema.safeParse(data);
  if (!person.success) return { ok: true, undo: null };
  const log = await supabase.rpc("admin_activity", {
    p_desk: "team",
    p_entity_id: person.data.id,
    p_limit: 1,
  });
  const [line] = activitySchema.safeParse(log.data).data ?? [];
  return { ok: true, undo: line?.undo === "yes" ? line.id : null };
}
