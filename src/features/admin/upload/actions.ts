"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure } from "../core/types";
import {
  type Answer,
  answerSchema,
  type Look,
  lookSchema,
  type Save,
  saveSchema,
  type TakenBack,
  takenBackSchema,
} from "./schemas";

const invalid: AdminFailure = { ok: false, error: "invalid", field: null };
const answers = z.array(answerSchema);
type Answers = { ok: true; answers: Answer[] } | AdminFailure;

/** What these rows would do. Nothing is saved: the database tries them and takes them back. */
export async function lookAtRows(input: Look): Promise<Answers> {
  await requireRole("admin", "/admin");
  const parsed = lookSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { kind, rows, addBrands, assignedTo } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_upload", {
    p_entity: kind,
    p_rows: rows,
    p_add_brands: addBrands,
    p_assigned_to: assignedTo ?? undefined,
  });
  if (error) return failure(error);
  const said = answers.safeParse(data);
  return said.success ? { ok: true, answers: said.data } : { ...invalid, error: "generic" };
}

/**
 * Saves one part of a file. Sending a part twice does no harm: the second time its rows are the
 * same as what is there, so a save that broke off can simply go on.
 */
export async function saveRows(input: Save, last: boolean): Promise<Answers> {
  await requireRole("admin", "/admin");
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { kind, rows, addBrands, assignedTo, id, file, count, left } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_upload", {
    p_entity: kind,
    p_rows: rows,
    p_upload: id,
    p_file: file,
    p_row_count: count,
    p_left_out: left,
    p_add_brands: addBrands,
    p_assigned_to: assignedTo ?? undefined,
  });
  if (error) return failure(error);
  const said = answers.safeParse(data);
  if (!said.success) return { ...invalid, error: "generic" };
  if (last) {
    after(flushPushOutboxQuietly);
    refresh();
  }
  return { ok: true, answers: said.data };
}

/** Takes a file back, some rows at a time: asked again while `more` is true. */
export async function takeBackUpload(
  id: string,
): Promise<({ ok: true } & TakenBack) | AdminFailure> {
  await requireRole("admin", "/admin");
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_undo_upload", { p_id: parsed.data });
  if (error) return failure(error);
  const said = takenBackSchema.safeParse(data);
  if (!said.success) return { ...invalid, error: "generic" };
  if (!said.data.more) refresh();
  return { ok: true, ...said.data };
}
