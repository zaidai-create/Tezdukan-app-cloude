"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { failure } from "../core/failure";
import type { AdminFailure, DoneResult } from "../core/types";
import { type FreeRider, freeRiderSchema, moneySchema, type RiderMoneyEntry } from "./schemas";

const path = "/admin/riders";
const invalid: AdminFailure = { ok: false, error: "invalid", field: null };

/** Who could take this order, the nearest free rider first. */
export async function freeRiders(
  orderId: string,
): Promise<{ ok: true; riders: FreeRider[] } | AdminFailure> {
  await requireRole("admin", path);
  if (!z.uuid().safeParse(orderId).success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_free_riders", { p_order_id: orderId });
  if (error) return failure(error);
  const riders = z.array(freeRiderSchema).safeParse(data);
  return riders.success ? { ok: true, riders: riders.data } : { ...invalid, error: "generic" };
}

/** Hands an order to a rider, or with no rider back to the dukan. */
export async function giveOrder(orderId: string, riderId: string | null): Promise<DoneResult> {
  await requireRole("admin", path);
  const parsed = z
    .object({ order: z.uuid(), rider: z.uuid().nullable() })
    .safeParse({ order: orderId, rider: riderId });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_give_order", {
    p_order_id: parsed.data.order,
    p_rider_id: parsed.data.rider ?? undefined,
  });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}

/** Cash a rider handed in, pay they got, or a correction of either account. */
export async function writeRiderMoney(input: RiderMoneyEntry): Promise<DoneResult> {
  await requireRole("admin", path);
  const parsed = moneySchema.safeParse(input);
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_rider_money", {
    p_rider_id: parsed.data.rider,
    p_kind: parsed.data.kind,
    p_amount_paisa: parsed.data.amount,
    p_note: parsed.data.note || undefined,
  });
  if (error) return failure(error);
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true };
}

/** Takes a line written by hand out of the sum. It stays in the account, struck through. */
export async function crossOutRiderMoney(id: string, reason: string): Promise<DoneResult> {
  await requireRole("admin", path);
  const parsed = z
    .object({ id: z.uuid(), reason: z.string().trim().min(3).max(200) })
    .safeParse({ id, reason });
  if (!parsed.success) return invalid;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("admin_void_rider_money", {
    p_id: parsed.data.id,
    p_reason: parsed.data.reason,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true };
}
