import "server-only";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { auditEntrySchema, flagSchema } from "./schemas";

/** Admin reads. Every RPC checks for platform staff itself; these only parse the answers. */

async function call<T>(
  fn: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  const supabase = await getSupabaseServerClient();
  // The admin RPCs are typed in database.types.ts; one helper keeps the pages short.
  const { data, error } = await supabase.rpc(fn as "admin_overview", args as never);
  if (error) throw new Error(error.message);
  return schema.parse(data);
}

export const getFlags = () => call("admin_flags", {}, z.array(flagSchema));

export const getAudit = () => call("admin_audit", { p_limit: 80 }, z.array(auditEntrySchema));
