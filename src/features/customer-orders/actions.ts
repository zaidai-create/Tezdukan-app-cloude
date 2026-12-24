"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { storefrontProductSchema, type StorefrontProduct } from "@/features/storefront/schemas";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  type AmountLimit,
  amountLimitOf,
  type CouponOffer,
  couponOfferSchema,
  customerOrderStatuses,
  orderErrorKey,
  placeOrderSchema,
  type ProblemReason,
  problemReasons,
  type Replacement,
  replacementSchema,
  type CustomerOrderStatus,
  type OrderError,
  type PlaceOrderInput,
} from "./schemas";

export type OrderResult<T> =
  { ok: true; data: T } | { ok: false; error: OrderError; limit?: AmountLimit | null };

const placedSchema = z.object({ id: z.uuid(), order_number: z.string() });

/** Places the shopper's cart at one dukan; the database prices it from the live shelf. */
export async function placeCustomerOrder(
  input: PlaceOrderInput,
): Promise<OrderResult<{ id: string; orderNumber: string }>> {
  const parsed = placeOrderSchema.safeParse(input);
  if (!parsed.success) {
    const addressIssue = parsed.error.issues.some((issue) => issue.path[0] === "addressId");
    return { ok: false, error: addressIssue ? "address_required" : "generic" };
  }
  const supabase = await getSupabaseServerClient();
  // The database checks the address is the shopper's own, has a pin, and is inside the
  // dukan's delivery radius.
  const args = {
    p_shop_id: parsed.data.shopId,
    p_items: parsed.data.items.map((item) => ({ inventory_id: item.inventoryId, qty: item.qty })),
    p_address_id: parsed.data.addressId,
    p_note: parsed.data.note ?? "",
    p_request_id: parsed.data.requestId,
    p_if_unavailable: parsed.data.ifUnavailable,
  };
  const { data, error } = parsed.data.coupon
    ? await supabase.rpc("place_order_with_coupon", { ...args, p_coupon: parsed.data.coupon })
    : await supabase.rpc("place_customer_order", args);
  const placed = placedSchema.safeParse(data);
  if (error || !placed.success) {
    return {
      ok: false,
      error: orderErrorKey(error?.message),
      limit: amountLimitOf(error?.message, error?.details),
    };
  }
  after(flushPushOutboxQuietly);
  return { ok: true, data: { id: placed.data.id, orderNumber: placed.data.order_number } };
}

const couponInput = z.object({
  shopId: z.uuid(),
  subtotalPaisa: z.number().int().min(0).max(1_000_000_000),
});

/** Offers the shopper can use at this dukan, including ones that only need a bigger bill. */
export async function getCouponOffers(
  shopId: string,
  subtotalPaisa: number,
): Promise<CouponOffer[]> {
  const parsed = couponInput.safeParse({ shopId, subtotalPaisa });
  if (!parsed.success) return [];
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase.rpc("my_coupons", {
    p_shop_id: parsed.data.shopId,
    p_subtotal_paisa: parsed.data.subtotalPaisa,
  });
  const offers = z.array(couponOfferSchema).safeParse(data);
  return offers.success ? offers.data : [];
}

/** Checks a typed code against this dukan's part of the cart. */
export async function checkCoupon(
  code: string,
  shopId: string,
  subtotalPaisa: number,
): Promise<OrderResult<CouponOffer>> {
  const parsed = couponInput.extend({ code: z.string().trim().min(1).max(30) }).safeParse({
    code,
    shopId,
    subtotalPaisa,
  });
  if (!parsed.success) return { ok: false, error: "coupon_not_found" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("check_coupon", {
    p_code: parsed.data.code,
    p_shop_id: parsed.data.shopId,
    p_subtotal_paisa: parsed.data.subtotalPaisa,
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  const offer = couponOfferSchema.safeParse(data);
  if (!offer.success) return { ok: false, error: "coupon_not_found" };
  // A bill that is still too small is not a mistake: the coupon waits until more is added.
  if (offer.data.error && offer.data.error !== "coupon_minimum") {
    return { ok: false, error: orderErrorKey(offer.data.error) };
  }
  return { ok: true, data: offer.data };
}

const statusSchema = z.object({
  orderId: z.uuid(),
  to: z.enum(customerOrderStatuses),
  reason: z.string().trim().max(300).optional(),
});

/** Accept, reject, pack, send or deliver (dukan), or cancel while new (customer). */
export async function updateCustomerOrderStatus(
  orderId: string,
  to: CustomerOrderStatus,
  reason?: string,
): Promise<OrderResult<null>> {
  const parsed = statusSchema.safeParse({ orderId, to, reason });
  if (!parsed.success) return { ok: false, error: "generic" };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_customer_order_status", {
    p_order_id: parsed.data.orderId,
    p_to: parsed.data.to,
    p_reason: parsed.data.reason,
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  refresh();
  after(flushPushOutboxQuietly);
  return { ok: true, data: null };
}

const reorderSchema = z.array(storefrontProductSchema.extend({ qty: z.number().int().min(1) }));
export type ReorderLine = StorefrontProduct & { qty: number };

/** What can be ordered again from a past order, at today's prices, for the cart. */
export async function getReorderLines(orderId: string): Promise<OrderResult<ReorderLine[]>> {
  const id = z.uuid().safeParse(orderId);
  if (!id.success) return { ok: false, error: "generic" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("reorder_customer_order", { p_order_id: id.data });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  const lines = reorderSchema.safeParse(data);
  return lines.success ? { ok: true, data: lines.data } : { ok: false, error: "generic" };
}

const rateSchema = z.object({
  orderId: z.uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

const rateItemsSchema = z.object({
  orderId: z.uuid(),
  ratings: z
    .array(z.object({ itemId: z.uuid(), rating: z.number().int().min(1).max(5) }))
    .min(1)
    .max(100),
});

/** Stars for things bought in a delivered order; they show on the product for every shopper. */
export async function rateOrderItems(
  orderId: string,
  ratings: { itemId: string; rating: number }[],
): Promise<OrderResult<{ saved: number }>> {
  const parsed = rateItemsSchema.safeParse({ orderId, ratings });
  if (!parsed.success) return { ok: false, error: "invalid_rating" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("rate_order_items", {
    p_order_id: parsed.data.orderId,
    p_ratings: parsed.data.ratings.map((line) => ({ item_id: line.itemId, rating: line.rating })),
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  return { ok: true, data: { saved: z.number().int().catch(0).parse(data) } };
}

const lineSchema = z.uuid();

/** The dukan's own products that can stand in for a missing line (same price or less). */
export async function findReplacements(itemId: string): Promise<OrderResult<Replacement[]>> {
  const parsed = lineSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "generic" };
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("order_item_replacements", { p_item_id: parsed.data });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  return { ok: true, data: z.array(replacementSchema).parse(data) };
}

/** Takes a line the dukan does not have out of the order; the total follows. */
export async function removeOrderItem(itemId: string): Promise<OrderResult<null>> {
  const parsed = lineSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "generic" };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("remove_order_item", { p_item_id: parsed.data });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  refresh();
  after(flushPushOutboxQuietly);
  return { ok: true, data: null };
}

/** Sends a similar product (same price or less) in place of a missing line. */
export async function replaceOrderItem(
  itemId: string,
  inventoryId: string,
): Promise<OrderResult<null>> {
  const item = lineSchema.safeParse(itemId);
  const replacement = lineSchema.safeParse(inventoryId);
  if (!item.success || !replacement.success) return { ok: false, error: "generic" };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("replace_order_item", {
    p_item_id: item.data,
    p_inventory_id: replacement.data,
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  refresh();
  after(flushPushOutboxQuietly);
  return { ok: true, data: null };
}

const problemSchema = z.object({
  orderId: z.uuid(),
  reason: z.enum(problemReasons),
  details: z.string().trim().max(1000).optional(),
});

/** Tells the TezDukan team (in the support chat) and the dukan what went wrong. */
export async function reportOrderProblem(
  orderId: string,
  reason: ProblemReason,
  details?: string,
): Promise<OrderResult<null>> {
  const parsed = problemSchema.safeParse({ orderId, reason, details });
  if (!parsed.success) return { ok: false, error: "invalid_reason" };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("report_order_problem", {
    p_order_id: parsed.data.orderId,
    p_reason: parsed.data.reason,
    p_details: parsed.data.details || undefined,
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  refresh();
  after(flushPushOutboxQuietly);
  return { ok: true, data: null };
}

/** Stars (and a few words) for the dukan after a delivered order. */
export async function rateOrder(
  orderId: string,
  rating: number,
  comment?: string,
): Promise<OrderResult<{ rating: number }>> {
  const parsed = rateSchema.safeParse({ orderId, rating, comment });
  if (!parsed.success) return { ok: false, error: "invalid_rating" };
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("rate_customer_order", {
    p_order_id: parsed.data.orderId,
    p_rating: parsed.data.rating,
    p_comment: parsed.data.comment || undefined,
  });
  if (error) return { ok: false, error: orderErrorKey(error.message) };
  refresh();
  return { ok: true, data: { rating: parsed.data.rating } };
}
