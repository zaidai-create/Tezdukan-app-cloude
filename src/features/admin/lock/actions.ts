"use server";

import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { type LockAnswer, lockAnswerSchema } from "./state";

const DEVICE_COOKIE = "td_panel_device";
const pinSchema = z.string().regex(/^\d{4}$/);

/** Which browser this is: a long random word only the server can read, plus how it names itself. */
async function thisDevice() {
  const [store, head] = await Promise.all([cookies(), headers()]);
  const known = store.get(DEVICE_COOKIE)?.value;
  let word = known && /^[0-9a-f]{64}$/.test(known) ? known : null;
  if (!word) {
    word = randomBytes(32).toString("hex");
    store.set(DEVICE_COOKIE, word, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
  }
  return {
    p_device: word,
    p_agent: head.get("user-agent")?.slice(0, 300),
    p_ip: head.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 60),
  };
}

function answer(data: unknown, error: { message: string } | null): LockAnswer | null {
  if (error) {
    console.error("[lock]", error.message);
    return null;
  }
  // A wrong try, a new device or a new PIN tells the owners: send the push now.
  after(flushPushOutboxQuietly);
  return lockAnswerSchema.safeParse(data).data ?? null;
}

/** The password once more. The database compares it and counts wrong tries. */
export async function checkPassword(password: string): Promise<LockAnswer | null> {
  const parsed = z.string().min(1).max(72).safeParse(password);
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_password", { p_password: parsed.data ?? "" });
  return answer(data, error);
}

/** Opens the panel, or proves again who sits there. */
export async function unlockPanel(pin: string): Promise<LockAnswer | null> {
  const parsed = pinSchema.safeParse(pin);
  if (!parsed.success) return null;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_unlock", {
    p_pin: parsed.data,
    ...(await thisDevice()),
  });
  return answer(data, error);
}

const newPinSchema = z.object({
  pin: pinSchema,
  old: pinSchema.optional(),
  code: z.string().trim().min(1).max(40).optional(),
});

/** A first PIN, another one (with the old one), or a new one with the paper code. */
export async function savePin(input: z.input<typeof newPinSchema>): Promise<LockAnswer | null> {
  const parsed = newPinSchema.safeParse(input);
  if (!parsed.success) return null;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_set_pin", {
    p_pin: parsed.data.pin,
    p_old: parsed.data.old,
    p_code: parsed.data.code,
    ...(await thisDevice()),
  });
  return answer(data, error);
}
