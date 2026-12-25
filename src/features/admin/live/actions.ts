"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { DoneResult } from "../core/types";

/** One more message to a dukan about an order that waits. */
export async function remindDukan(orderId: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/live");
  const id = z.uuid().safeParse(orderId);
  if (!id.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_remind_shop", { p_order_id: id.data });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}
