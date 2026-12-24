"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure, DoneResult } from "../core/types";
import {
  type Gift,
  giftSchema,
  type GroupMessage,
  groupMessageSchema,
  type Touch,
  touchSchema,
} from "./schemas";

const path = "/admin/crm";
const invalid: AdminFailure = { ok: false, error: "invalid", field: null };

const touchAnswer = z.object({ undo: z.uuid().nullable() });

/**
 * Writes down a call, a visit or a note, ticks off what it dealt with, sets the next follow-up
 * and moves the lead: one save, so half of it can never go missing (admin_crm_log).
 */
export async function logTouch(
  input: Touch,
): Promise<{ ok: true; undo: string | null } | AdminFailure> {
  await requireRole("admin", path);
  const parsed = touchSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { subject, id, kind, outcome, body, done, next, stage, lost_reason } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_crm_log", {
    p_subject: subject,
    p_id: id,
    p_kind: kind,
    p_outcome: outcome ?? undefined,
    p_body: body || undefined,
    p_done: done.length > 0 ? done : undefined,
    p_next: next ?? undefined,
    p_stage: stage ?? undefined,
    p_lost_reason: stage === "lost" ? (lost_reason ?? undefined) : undefined,
  });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true, undo: touchAnswer.safeParse(data).data?.undo ?? null };
}

/** Takes a note off the story, or puts it back. Only one's own; owners may take off any. */
export async function dropNote(id: string, back = false): Promise<DoneResult> {
  await requireRole("admin", path);
  const parsed = z.object({ id: z.uuid(), back: z.boolean() }).safeParse({ id, back });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_crm_drop_note", {
    p_id: parsed.data.id,
    p_back: parsed.data.back,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}

/** "This lead is that dukan": they signed up with another number. */
export async function joinLead(
  lead: string,
  found: { kind: "shop" | "org"; id: string },
): Promise<DoneResult> {
  await requireRole("admin", path);
  const parsed = z
    .object({ lead: z.uuid(), kind: z.enum(["shop", "org"]), id: z.uuid() })
    .safeParse({ lead, ...found });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_crm_join", {
    p_lead_id: parsed.data.lead,
    ...(parsed.data.kind === "shop" ? { p_shop_id: parsed.data.id } : { p_org_id: parsed.data.id }),
  });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}

const sentAnswer = z.object({ sent: z.number(), push: z.number(), code: z.string().nullable() });
export type GroupSent = z.infer<typeof sentAnswer>;

/** One message to a group of customers, with a coupon only they can use if asked. */
export async function messageGroup(
  input: GroupMessage,
): Promise<({ ok: true } & GroupSent) | AdminFailure> {
  await requireRole("admin", path);
  const parsed = groupMessageSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { group, tag, title, body, link, coupon } = parsed.data;
  const supabase = await getSupabaseServerClient();
  // A group or a tag may be missing: the function takes null for either, its type does not say so.
  const { data, error } = await supabase.rpc("admin_message_group", {
    p_group: group as string,
    p_tag: tag as string,
    p_title: title,
    p_body: body,
    p_link: link ?? undefined,
    p_coupon: coupon ?? undefined,
  });
  if (error) return failure(error);
  const answer = sentAnswer.safeParse(data);
  after(flushPushOutboxQuietly);
  refresh();
  return answer.success ? { ok: true, ...answer.data } : { ...invalid, error: "generic" };
}

const giftAnswer = z.object({ id: z.uuid(), code: z.string() });

/** "Sorry about that": rupees off this one person's next order (admin_give_coupon). */
export async function giveCoupon(
  input: Gift,
): Promise<{ ok: true; id: string; code: string } | (AdminFailure & { limit: number | null })> {
  await requireRole("admin", path);
  const parsed = giftSchema.safeParse(input);
  if (!parsed.success) return { ...invalid, limit: null };
  const { person, amount_paisa, days, note, order } = parsed.data;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_give_coupon", {
    p_user_id: person,
    p_amount_paisa: amount_paisa,
    p_days: days,
    p_note: note,
    p_order_id: order ?? undefined,
  });
  if (error) {
    const limit = Number(error.details);
    return {
      ...failure(error),
      limit: error.message === "over_your_limit" && limit > 0 ? limit : null,
    };
  }
  const answer = giftAnswer.safeParse(data);
  after(flushPushOutboxQuietly);
  refresh();
  return answer.success
    ? { ok: true, ...answer.data }
    : { ...invalid, error: "generic", limit: null };
}
