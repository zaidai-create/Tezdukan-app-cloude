"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { adminErrorKey, type DoneResult } from "../core/types";

/**
 * Takes away a name people search by, or an extra photo. Only the catalog desk may (RLS); the
 * log keeps what it was.
 */
export async function removeFromCatalog(
  what: "product_aliases" | "product_images",
  id: string,
): Promise<DoneResult> {
  await requireRole("admin", "/admin/catalog");
  const parsed = z
    .object({ what: z.enum(["product_aliases", "product_images"]), id: z.uuid() })
    .safeParse({ what, id });
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { error, count } = await supabase
    .from(parsed.data.what)
    .delete({ count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: adminErrorKey(error.message), field: null };
  if (count === 0) return { ok: false, error: "not_found", field: null };
  refresh();
  return { ok: true };
}
