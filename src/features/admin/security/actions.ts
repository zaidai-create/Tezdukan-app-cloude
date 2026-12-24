"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { DoneResult } from "../core/types";

const invalid: DoneResult = { ok: false, error: "invalid", field: null };

const deviceSchema = z.object({ id: z.uuid(), what: z.enum(["end", "refuse", "approve"]) });
export type DeviceStep = z.input<typeof deviceSchema>["what"];

/** Signs a device out, shuts it out for good, or lets a waiting one in. */
export async function setDevice(id: string, what: DeviceStep): Promise<DoneResult> {
  await requireRole("admin", "/admin/security");
  const parsed = deviceSchema.safeParse({ id, what });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_device", {
    p_id: parsed.data.id,
    p_do: parsed.data.what,
  });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}

/** For a colleague who forgot their PIN: the next one is chosen after their password. */
export async function clearPin(userId: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/security");
  const parsed = z.uuid().safeParse(userId);
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_reset_pin", { p_user_id: parsed.data });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}
