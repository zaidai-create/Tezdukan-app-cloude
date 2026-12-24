"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { DoneResult } from "../core/types";

/** The team has finished with a chat: it leaves the list, and the assistant answers again. */
export async function finishChat(id: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/support");
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_finish_chat", { p_id: id });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}
