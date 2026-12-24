"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type AdminError = "generic" | "not_allowed" | "invalid";
export type AdminResult = { ok: true } | { ok: false; error: AdminError };

export async function setFlag(key: string, enabled: boolean): Promise<AdminResult> {
  const parsed = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]*$/), enabled: z.boolean() });
  const input = parsed.safeParse({ key, enabled });
  if (!input.success) return { ok: false, error: "invalid" };
  await requireRole("admin", "/admin");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_flag", {
    p_key: input.data.key,
    p_enabled: input.data.enabled,
  });
  if (error)
    return { ok: false, error: error.message === "not_allowed" ? "not_allowed" : "generic" };
  refresh();
  return { ok: true };
}
