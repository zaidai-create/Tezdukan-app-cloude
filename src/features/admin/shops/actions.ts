"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { read } from "../core/rpc";
import { adminErrorKey, type AdminErrorKey } from "../core/types";
import { type Gaps, gapsSchema, GAPS_AT_ONCE } from "./gaps";

const askSchema = z.object({
  shop: z.uuid(),
  query: z.string().trim().max(80),
  category: z.uuid().nullable(),
  from: z.number().int().min(0).max(10_000),
});

/** Products of the master list this dukan does not sell yet. */
export async function findGaps(input: z.input<typeof askSchema>): Promise<Gaps> {
  await requireRole("admin", "/admin/shops");
  const ask = askSchema.parse(input);
  return read(
    "admin_shelf_gaps",
    {
      p_shop_id: ask.shop,
      p_query: ask.query || undefined,
      p_category: ask.category,
      p_limit: GAPS_AT_ONCE,
      p_offset: ask.from,
    },
    gapsSchema,
  );
}

const fillSchema = z.object({
  shop: z.uuid(),
  items: z
    .array(
      z.object({
        id: z.uuid(),
        price_paisa: z.number().int().min(0).max(100_000_000).optional(),
        qty: z.number().int().min(0).max(100_000),
      }),
    )
    .min(1)
    .max(200),
});

/** Puts them on the shelf; the dukandar is told how many. */
export async function fillShelf(
  input: z.input<typeof fillSchema>,
): Promise<{ ok: true; added: number } | { ok: false; error: AdminErrorKey }> {
  await requireRole("admin", "/admin/shops");
  const parsed = fillSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_fill_shelf", {
    p_shop_id: parsed.data.shop,
    p_items: parsed.data.items,
  });
  if (error) return { ok: false, error: adminErrorKey(error.message) };
  const answer = z.object({ added: z.number() }).safeParse(data);
  after(flushPushOutboxQuietly);
  refresh();
  return answer.success ? { ok: true, added: answer.data.added } : { ok: false, error: "generic" };
}
