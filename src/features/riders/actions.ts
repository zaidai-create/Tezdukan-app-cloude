"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  type RiderError,
  riderErrorKey,
  type RiderHome,
  riderHomeSchema,
  riderReasons,
  type RiderResult,
  riderSteps,
} from "./schemas";

const generic: { ok: false; error: RiderError } = { ok: false, error: "generic" };

function homeOf(data: unknown): RiderResult<RiderHome> {
  // Somebody hears about every step: the dukan, the customer, the next rider or the team.
  after(flushPushOutboxQuietly);
  const home = riderHomeSchema.safeParse(data);
  return home.success ? { ok: true, data: home.data } : generic;
}

const dutySchema = z.object({
  on: z.boolean(),
  place: z.object({ lat: z.number(), lng: z.number() }).nullable(),
});

/** Starts or ends the working day. Without a place the team can still send the rider by hand. */
export async function setDuty(
  on: boolean,
  place: { lat: number; lng: number } | null,
): Promise<RiderResult<RiderHome>> {
  const parsed = dutySchema.safeParse({ on, place });
  if (!parsed.success) return generic;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("rider_duty", {
    p_on: parsed.data.on,
    p_lat: parsed.data.place?.lat,
    p_lng: parsed.data.place?.lng,
  });
  return error ? { ok: false, error: riderErrorKey(error.message) } : homeOf(data);
}

const stepSchema = z.object({
  job: z.uuid(),
  step: z.enum(riderSteps),
  reason: z.enum(riderReasons).nullable(),
});

/** Yes, no, picked up, delivered, or something is wrong. */
export async function moveJob(input: z.input<typeof stepSchema>): Promise<RiderResult<RiderHome>> {
  const parsed = stepSchema.safeParse(input);
  if (!parsed.success) return generic;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("rider_step", {
    p_job_id: parsed.data.job,
    p_step: parsed.data.step,
    p_reason: parsed.data.reason ?? undefined,
  });
  return error ? { ok: false, error: riderErrorKey(error.message) } : homeOf(data);
}

/** The dukan asks TezDukan for a rider, or brings the order itself after all. */
export async function askRider(orderId: string, wanted: boolean): Promise<RiderResult<null>> {
  if (!z.uuid().safeParse(orderId).success) return generic;
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc(wanted ? "ask_rider" : "unask_rider", {
    p_order_id: orderId,
  });
  if (error) return { ok: false, error: riderErrorKey(error.message) };
  after(flushPushOutboxQuietly);
  refresh();
  return { ok: true, data: null };
}
