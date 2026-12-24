"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  type BroadcastAudience,
  type BroadcastReach,
  broadcastReachSchema,
  type SendBroadcastInput,
  sendBroadcastSchema,
} from "./schemas";

/** Admin changes. The RPCs check for an admin and write the audit log; these map errors. */

export type AdminError = "generic" | "not_allowed" | "reason_required" | "invalid";
export type AdminResult = { ok: true } | { ok: false; error: AdminError };

function errorKey(message: string | undefined): AdminError {
  if (message === "not_allowed" || message === "not_authorized") return "not_allowed";
  if (message === "reason_required") return "reason_required";
  if (message === "invalid_status" || message === "invalid_input") return "invalid";
  return "generic";
}

async function run(fn: string, args: Record<string, unknown>): Promise<AdminResult> {
  await requireRole("admin", "/admin");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc(fn as "admin_set_flag", args as never);
  if (error) return { ok: false, error: errorKey(error.message) };
  // Approvals and pauses notify the owner; send the push now rather than on the next sweep.
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}

export async function setFlag(key: string, enabled: boolean): Promise<AdminResult> {
  const parsed = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/), enabled: z.boolean() });
  const input = parsed.safeParse({ key, enabled });
  if (!input.success) return { ok: false, error: "invalid" };
  return run("admin_set_flag", { p_key: input.data.key, p_enabled: input.data.enabled });
}

export type BroadcastError = AdminError | "person_not_found" | "rate_limited";

/** How many people an audience reaches, and how many get phone alerts. */
export async function getBroadcastReach(
  audience: Exclude<BroadcastAudience, "one">,
): Promise<{ ok: true; data: BroadcastReach } | { ok: false; error: AdminError }> {
  await requireRole("admin", "/admin/broadcast");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_broadcast_reach", { p_audience: audience });
  if (error) return { ok: false, error: errorKey(error.message) };
  const reach = broadcastReachSchema.safeParse(data);
  return reach.success ? { ok: true, data: reach.data } : { ok: false, error: "generic" };
}

/** Sends a notification (in the app and as a phone alert) to a group or one person. */
export async function sendBroadcast(
  input: SendBroadcastInput,
): Promise<
  { ok: true; data: { sent: number; push: number } } | { ok: false; error: BroadcastError }
> {
  await requireRole("admin", "/admin/broadcast");
  const parsed = sendBroadcastSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { audience, title, body, link, phone } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_broadcast", {
    p_audience: audience,
    p_title: title,
    p_body: body,
    p_link: link === "none" ? undefined : link,
    p_phone: audience === "one" ? phone : undefined,
  });
  if (error) {
    if (error.message === "person_not_found" || error.message === "rate_limited") {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: errorKey(error.message) };
  }
  const result = z.object({ sent: z.number().int(), push: z.number().int() }).safeParse(data);
  after(flushPushOutboxQuietly);
  refresh();
  return result.success ? { ok: true, data: result.data } : { ok: false, error: "generic" };
}
