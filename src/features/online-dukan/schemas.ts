import { z } from "zod";

/** The "Online dukan" settings, as shop_storefront and update_shop_storefront return them. */
export const shopStorefrontSchema = z.object({
  shop_id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  is_approved: z.boolean(),
  is_live: z.boolean(),
  /** What the dukandar chose; differs from is_live while the team keeps the dukan closed. */
  wants_live: z.boolean().catch(false).default(false),
  paused_reason: z.string().nullable().catch(null).default(null),
  /** Who sets the delivery terms: this dukan, the city's defaults, or the team for this dukan. */
  terms_by: z.enum(["dukan", "platform", "admin"]).catch("dukan").default("dukan"),
  locked_terms: z.array(z.string()).catch([]).default([]),
  /** What TezDukan adds on top for now (rush hour); the numbers below are the dukan's own. */
  rush_fee_paisa: z.number().int().nonnegative().catch(0).default(0),
  rush_minutes: z.number().int().nonnegative().catch(0).default(0),
  tagline: z.string().nullable(),
  eta_minutes: z.number().int(),
  min_order_paisa: z.number().int().nonnegative(),
  delivery_fee_paisa: z.number().int().nonnegative(),
  free_delivery_above_paisa: z.number().int().nonnegative().nullable(),
  delivery_radius_m: z.number().int().positive(),
  serves_all_city: z.boolean(),
  lat: z.coerce.number().nullable(),
  lng: z.coerce.number().nullable(),
  address_line: z.string().nullable(),
  photo_path: z.string().nullable(),
  cover_path: z.string().nullable(),
  description: z.string().nullable(),
  visible_products: z.number().int().nonnegative(),
  can_edit: z.boolean(),
});
export type ShopStorefront = z.infer<typeof shopStorefrontSchema>;

/** Terms the team has set for this dukan or its area: shown, but not the dukandar's to change. */
export const isLocked = (
  store: Pick<ShopStorefront, "locked_terms">,
  term: "fee" | "free_above" | "min_order" | "eta",
): boolean => store.locked_terms.includes(term);

/**
 * How far a dukan delivers, in metres. A dukandar picks 1 to 6 km (a dense mohalla needs
 * less, a spread-out one more); the TezDukan team can set a wider area from the admin panel.
 */
export const radiusOptions = [1000, 2000, 3000, 4000, 5000, 6000] as const;
export const MAX_OWNER_RADIUS_M = 6000;

/** Delivery times offered as chips; a dukan's own value is added when it is not one of these. */
export const etaOptions = [15, 20, 30, 45, 60] as const;

export const storefrontTermsSchema = z.object({
  eta_minutes: z.number().int().min(5).max(240),
  min_order_paisa: z.number().int().min(0).max(10_000_000),
  delivery_fee_paisa: z.number().int().min(0).max(100_000),
  /** 0 means no free-delivery offer. */
  free_delivery_above_paisa: z.number().int().min(0).max(10_000_000),
  tagline: z.string().trim().max(120),
  delivery_radius_m: z.number().int().min(500).max(MAX_OWNER_RADIUS_M),
});
export type StorefrontTerms = z.infer<typeof storefrontTermsSchema>;
