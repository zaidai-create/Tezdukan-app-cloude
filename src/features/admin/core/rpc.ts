import "server-only";
import { connection } from "next/server";
import type { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

type Functions = Database["public"]["Functions"];
export type AdminFunction = Extract<keyof Functions, `admin_${string}`>;

/**
 * Reads through one of the admin functions, under the signed-in person's own session. The
 * function checks their desk; this checks the shape of the answer.
 */
export async function read<T>(
  fn: AdminFunction,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  await connection();
  const supabase = await getSupabaseServerClient();
  // Absent arguments are left out, so the function's own defaults apply.
  const given = Object.fromEntries(
    Object.entries(args).filter(([, value]) => value !== null && value !== undefined),
  );
  const { data, error } = await supabase.rpc(fn as "admin_settings", given as never);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    // Names the function and the field, so a mismatch is found from the log alone.
    const issue = parsed.error.issues[0];
    throw new Error(`${fn}: unexpected answer at ${issue?.path.join(".")}: ${issue?.message}`);
  }
  return parsed.data;
}
