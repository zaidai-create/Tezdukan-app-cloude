"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure } from "../core/types";
import { type Entry, entrySchema } from "./schemas";

const invalid: AdminFailure = { ok: false, error: "invalid", field: null };
const answerSchema = z.object({ id: z.uuid(), balance_paisa: z.number() });

type Written = { ok: true; id: string; balance: number } | AdminFailure;

function finish(data: unknown): Written {
  // The dukan hears about it on its phone too.
  after(flushPushOutboxQuietly);
  refresh();
  const answer = answerSchema.safeParse(data);
  return answer.success
    ? { ok: true, id: answer.data.id, balance: answer.data.balance_paisa }
    : { ...invalid, error: "generic" };
}

/** Writes money that changed hands, or a correction, in a dukan's book. */
export async function writeEntry(input: Entry): Promise<Written> {
  await requireRole("admin", "/admin/money");
  const parsed = entrySchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { shop, kind, amount, method, reference, note, on } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_record_due", {
    p_shop_id: shop,
    p_kind: kind,
    p_amount_paisa: amount,
    p_method: method ?? undefined,
    p_reference: reference || undefined,
    p_note: note || undefined,
    p_on: on,
  });
  return error ? failure(error) : finish(data);
}

/** Crosses out a line written by hand. It stays in the book, and no longer counts. */
export async function crossOutEntry(id: string, reason: string): Promise<Written> {
  await requireRole("admin", "/admin/money");
  const parsed = z
    .object({ id: z.uuid(), reason: z.string().trim().min(3).max(300) })
    .safeParse({ id, reason });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_void_due", {
    p_id: parsed.data.id,
    p_reason: parsed.data.reason,
  });
  return error ? failure(error) : finish(data);
}
