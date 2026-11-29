import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  khataBookSchema,
  khataCustomerSchema,
  type KhataBook,
  type KhataCustomer,
} from "./schemas";

/** The shop's udhaar book: totals and every customer, who owes most first. */
export async function getKhataBook(shopId: string): Promise<KhataBook | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("khata_book", { p_shop_id: shopId });
  // Staff without khata access see the rest of the app, not an error.
  if (error?.message === "not_allowed") return null;
  if (error) throw new Error(error.message);
  return khataBookSchema.parse(data);
}

export async function getKhataCustomer(customerId: string): Promise<KhataCustomer | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("khata_customer", { p_customer_id: customerId });
  if (error?.message === "customer_not_found") return null;
  if (error) throw new Error(error.message);
  return khataCustomerSchema.parse(data);
}
