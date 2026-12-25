"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure, DoneResult } from "../core/types";

/** The team has finished with a chat: it leaves the list, and the assistant answers again. */
export async function finishChat(id: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/support");
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_finish_chat", { p_id: id });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}

export type DutyResult = { ok: true; freed: number } | AdminFailure;

/** Comes on duty, or goes home: chats nobody answered yet go back to the others. */
export async function setDuty(on: boolean): Promise<DutyResult> {
  await requireRole("admin", "/admin/support");
  if (typeof on !== "boolean") return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_duty", { p_on: on });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true, ...z.object({ freed: z.number() }).parse(data) };
}
