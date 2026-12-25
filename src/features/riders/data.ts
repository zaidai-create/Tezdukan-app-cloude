import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { type OrderRider, orderRiderSchema, type RiderHome, riderHomeSchema } from "./schemas";

/** Today for one of TezDukan's own riders; null for everybody else. */
export async function getRiderHome(): Promise<RiderHome | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("rider_home");
  if (error) throw new Error(error.message);
  return riderHomeSchema.nullable().parse(data);
}

/** The rider of an order, or null: a page about an order never fails because of its rider. */
export async function getOrderRider(orderId: string): Promise<OrderRider | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("order_rider", { p_order_id: orderId });
  if (error) return null;
  return orderRiderSchema.safeParse(data).data ?? null;
}
