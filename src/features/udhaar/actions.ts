"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireDukan } from "@/features/ordering/data";
import { normalizePkMobile } from "@/lib/phone";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { addCustomerSchema, addEntrySchema } from "./schemas";

export type KhataError = "invalid" | "invalid_phone" | "not_allowed" | "rate_limited" | "generic";
export type KhataResult<T> = { ok: true; data: T } | { ok: false; error: KhataError };

const known: readonly KhataError[] = ["invalid_phone", "not_allowed", "rate_limited"];
const fail = (message: string): { ok: false; error: KhataError } => ({
  ok: false,
  error: (known as readonly string[]).includes(message) ? (message as KhataError) : "generic",
});

export async function addKhataCustomer(input: {
  name: string;
  phone?: string;
}): Promise<KhataResult<{ id: string }>> {
  const parsed = addCustomerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const phoneText = parsed.data.phone ?? "";
  const phone = phoneText ? normalizePkMobile(phoneText) : null;
  if (phoneText && !phone) return { ok: false, error: "invalid_phone" };
  const { shopId } = await requireDukan("/dukan/udhaar");
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("khata_add_customer", {
    p_shop_id: shopId,
    p_name: parsed.data.name,
    p_phone: phone ?? undefined,
  });
  if (error) return fail(error.message);
  refresh();
  return { ok: true, data: { id: z.uuid().parse(data) } };
}

export async function addKhataEntry(input: {
  customerId: string;
  kind: "gave" | "got";
  amountPaisa: number;
  note?: string;
}): Promise<KhataResult<{ id: string; balancePaisa: number }>> {
  const parsed = addEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("khata_add_entry", {
    p_customer_id: parsed.data.customerId,
    p_kind: parsed.data.kind,
    p_amount_paisa: parsed.data.amountPaisa,
    p_note: parsed.data.note || undefined,
  });
  if (error) return fail(error.message);
  const result = z.object({ id: z.uuid(), balance_paisa: z.coerce.number().int() }).parse(data);
  refresh();
  return { ok: true, data: { id: result.id, balancePaisa: result.balance_paisa } };
}

export async function removeKhataEntry(entryId: string): Promise<KhataResult<number>> {
  const id = z.uuid().safeParse(entryId);
  if (!id.success) return { ok: false, error: "invalid" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("khata_remove_entry", { p_entry_id: id.data });
  if (error) return fail(error.message);
  refresh();
  return { ok: true, data: z.coerce.number().int().parse(data) };
}
