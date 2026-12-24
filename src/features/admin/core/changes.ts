"use server";

import { refresh, updateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { APP_TEXTS_TAG } from "@/i18n/overrides";
import { HELP_TAG } from "@/features/help/tag";
import { CONTENT_PAGES_TAG } from "@/features/legal/data";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { contentLocales } from "../content/locales";
import { wrongWords } from "../content/words";
import { failure } from "./failure";
import { type Change, changeSchema, type ChangesResult, type DoneResult } from "./types";

/**
 * Every change the control panel makes goes through here: one door in the app, one in the
 * database (admin_change), one line in the activity log, and an Undo.
 */

/** Changes in one go: a long list put in another order is the longest. */
const MOST = 60;

const answerSchema = z.object({
  result: z.object({ id: z.uuid().nullish() }).loose().nullish(),
  undo: z.uuid().nullable(),
});

const helpEntities: readonly (string | null | undefined)[] = ["topic", "question"];

/** Words, legal pages and help answers are part of the pages' static shell: build those again. */
function freshen(changes: readonly Pick<Change, "kind" | "target">[]) {
  if (changes.some((change) => change.kind === "text")) updateTag(APP_TEXTS_TAG);
  if (changes.some((change) => change.target.entity === "page")) updateTag(CONTENT_PAGES_TAG);
  if (changes.some((change) => helpEntities.includes(change.target.entity))) updateTag(HELP_TAG);
}

function finish() {
  // Changes may tell people (a dukan paused, an order moved): send the push now.
  after(flushPushOutboxQuietly);
  refresh();
}

/** New words the app could not show: a bracket left open, or a name it does not fill in. */
async function unreadable(changes: readonly Pick<Change, "kind" | "target" | "patch">[]) {
  for (const { kind, target, patch } of changes) {
    if (kind !== "text") continue;
    const locale = contentLocales.find((item) => item === target.locale);
    const text = typeof patch.value === "string" ? patch.value : "";
    if (!locale || !target.key || (await wrongWords(locale, target.key, text))) return true;
  }
  return false;
}

/** Makes the changes in order and stops at the first one that is refused. */
export async function makeChanges(input: Change[]): Promise<ChangesResult> {
  await requireRole("admin", "/admin");
  const parsed = z.array(changeSchema).min(1).max(MOST).safeParse(input);
  if (!parsed.success || (await unreadable(parsed.data))) {
    return { ok: false, error: "invalid", field: null, undo: [] };
  }
  const supabase = await getSupabaseServerClient();
  const undo: string[] = [];
  let id: string | null = null;
  for (const change of parsed.data) {
    const { data, error } = await supabase.rpc("admin_change", {
      p_kind: change.kind,
      p_target: change.target,
      p_patch: change.patch,
    });
    if (error) {
      if (undo.length > 0) {
        freshen(parsed.data);
        finish();
      }
      return { ...failure(error), undo };
    }
    const answer = answerSchema.safeParse(data);
    if (!answer.success) return { ok: false, error: "generic", field: null, undo };
    if (answer.data.undo) undo.unshift(answer.data.undo);
    id = answer.data.result?.id ?? id;
  }
  freshen(parsed.data);
  finish();
  return { ok: true, undo, id };
}

/** Takes changes back, newest first. The database refuses what can no longer be undone. */
export async function undoChanges(ids: string[]): Promise<DoneResult> {
  await requireRole("admin", "/admin");
  const parsed = z.array(z.uuid()).min(1).max(MOST).safeParse(ids);
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  for (const id of parsed.data) {
    const { error } = await supabase.rpc("admin_undo", { p_id: id });
    if (error) return failure(error);
  }
  updateTag(APP_TEXTS_TAG);
  updateTag(CONTENT_PAGES_TAG);
  updateTag(HELP_TAG);
  finish();
  return { ok: true };
}

/** Saves changes to happen by themselves at a time (platform_schedule runs every minute). */
export async function planChanges(input: Change[], runAt: string): Promise<DoneResult> {
  await requireRole("admin", "/admin");
  const parsed = z
    .object({ changes: z.array(changeSchema).min(1).max(20), at: z.iso.datetime() })
    .safeParse({ changes: input, at: runAt });
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  for (const change of parsed.data.changes) {
    const { error } = await supabase.rpc("admin_schedule", {
      p_kind: change.kind,
      p_target: change.target,
      p_patch: change.patch,
      p_run_at: parsed.data.at,
    });
    if (error) return failure(error);
  }
  refresh();
  return { ok: true };
}

export async function cancelPlanned(id: string): Promise<DoneResult> {
  await requireRole("admin", "/admin");
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return { ok: false, error: "invalid", field: null };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_unschedule", { p_id: parsed.data });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}
