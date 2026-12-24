"use server";

import { randomInt } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseAdminClient, hasAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import { adminErrorKey, type AdminFailure, type DoneResult } from "../core/types";
import { getDeletions } from "./data";

const decisionSchema = z.object({
  id: z.uuid(),
  status: z.enum(["in_review", "completed", "rejected"]),
  notes: z.string().trim().max(500),
});

/** Private files a person left behind, by the folder named after them. */
const personalBuckets = ["kyc-documents", "parchi-uploads", "shop-media"] as const;

/**
 * Removes the account itself: files, sign-in and profile. The database has already let go of the
 * personal details in old orders (admin_decide_deletion). Only for a request that says
 * `completed`, read as the signed-in team member, so this can never remove anyone else.
 */
async function removeAccount(requestId: string): Promise<boolean> {
  const request = (await getDeletions()).find((row) => row.id === requestId);
  if (request?.status !== "completed") return false;
  const person = request.user_id;
  if (!person) return true;
  const admin = getSupabaseAdminClient();
  for (const bucket of personalBuckets) {
    const { data } = await admin.storage.from(bucket).list(person, { limit: 100 });
    const paths = (data ?? []).filter((file) => file.id).map((file) => `${person}/${file.name}`);
    if (paths.length > 0) await admin.storage.from(bucket).remove(paths);
  }
  const { error } = await admin.auth.admin.deleteUser(person);
  if (error) console.error("[deletion]", error.message);
  return !error;
}

/** Yes, no, or "we are looking at it" to someone who asked for their account to be deleted. */
export async function decideDeletion(input: z.input<typeof decisionSchema>): Promise<DoneResult> {
  await requireRole("admin", "/admin/users");
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const { id, status, notes } = parsed.data;
  if (status === "completed" && !hasAdminClient()) {
    return { ok: false, error: "no_server_key", field: null };
  }
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_decide_deletion", {
    p_id: id,
    p_status: status,
    p_notes: notes || undefined,
  });
  if (error) return { ok: false, error: adminErrorKey(error.message), field: null };
  const done = status !== "completed" || (await removeAccount(id));
  refresh();
  return done ? { ok: true } : { ok: false, error: "account_left", field: null };
}

/** The last step again, for a request where it failed. */
export async function finishDeletion(id: string): Promise<DoneResult> {
  await requireRole("admin", "/admin/users");
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid", field: null };
  if (!hasAdminClient()) return { ok: false, error: "no_server_key", field: null };
  const done = await removeAccount(id);
  refresh();
  return done ? { ok: true } : { ok: false, error: "account_left", field: null };
}

/** Easy to say on the phone: a word and eight digits. */
function easyPassword(): string {
  const digits = String(randomInt(0, 100_000_000)).padStart(8, "0");
  return `Tez-${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/**
 * A new password for someone who forgot theirs, while codes cannot be texted. The database says
 * whether it is allowed (never for someone on the team), and keeps who did it.
 */
export async function giveNewPassword(
  personId: string,
): Promise<{ ok: true; password: string } | AdminFailure> {
  await requireRole("admin", "/admin/users");
  if (!z.uuid().safeParse(personId).success) return { ok: false, error: "invalid", field: null };
  if (!hasAdminClient()) return { ok: false, error: "no_server_key", field: null };
  const supabase = await getSupabaseServerClient();
  const allowed = await supabase.rpc("admin_new_password", { p_user_id: personId });
  if (allowed.error) return failure(allowed.error);
  const password = easyPassword();
  const { error } = await getSupabaseAdminClient().auth.admin.updateUserById(personId, {
    password,
  });
  if (error) {
    console.error("[password]", error.message);
    return { ok: false, error: "generic", field: null };
  }
  // Shown only once it is on record: nobody can use a password that was not written down.
  const kept = await supabase.rpc("admin_new_password", { p_user_id: personId, p_done: true });
  if (kept.error) return failure(kept.error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true, password };
}
