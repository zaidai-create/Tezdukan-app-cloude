"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure, DoneResult } from "../core/types";
import {
  audiences,
  type GroupAudience,
  type Message,
  messageSchema,
  type Reach,
  reachSchema,
  sentSchema,
} from "./schemas";

const invalid: AdminFailure = { ok: false, error: "invalid", field: null };

/** How many people a group is, and how many of them get a phone alert. */
export async function getReach(audience: GroupAudience): Promise<Reach> {
  await requireRole("admin", "/admin/broadcast");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_broadcast_reach", {
    p_audience: z.enum(audiences).parse(audience),
  });
  if (error) throw new Error(error.message);
  return reachSchema.parse(data);
}

/** Sends it now: in the app, and as a phone alert where people allow one. */
export async function sendMessage(
  input: Message,
): Promise<{ ok: true; sent: number; push: number } | AdminFailure> {
  await requireRole("admin", "/admin/broadcast");
  const parsed = messageSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { audience, title, body, link, phone } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_broadcast", {
    p_audience: audience,
    p_title: title,
    p_body: body,
    p_link: link ?? undefined,
    p_phone: audience === "one" ? (phone ?? undefined) : undefined,
  });
  if (error) return failure(error);
  const result = sentSchema.safeParse(data);
  after(flushPushOutboxQuietly);
  refresh();
  return result.success ? { ok: true, ...result.data } : { ...invalid, error: "generic" };
}

/** Keeps it until its time; platform_schedule sends it. */
export async function planMessage(input: Message, runAt: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/broadcast");
  const parsed = messageSchema.safeParse(input);
  const at = z.iso.datetime().safeParse(runAt);
  if (!parsed.success || !at.success) return invalid;
  const { audience, phone, ...words } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_schedule", {
    p_kind: "broadcast",
    p_target: {},
    p_patch: { audience, ...words, ...(audience === "one" ? { phone } : null) },
    p_run_at: at.data,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}
