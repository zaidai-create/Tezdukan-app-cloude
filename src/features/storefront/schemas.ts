import { z } from "zod";
import { shopHoursSchema } from "./hours";

export const storefrontProductSchema = z.object({
  id: z.uuid(),
  shop_id: z.uuid(),
  shop_name: z.string(),
  shop_slug: z.string(),
  name: z.string(),
  name_ur: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  unit: z.string(),
  is_loose: z.boolean(),
  selling_price_paisa: z.number().int().nonnegative(),
  mrp_paisa: z.number().int().nonnegative().nullable(),
  category_id: z.uuid().nullable(),
  is_favourite: z.boolean(),
  in_stock: z.boolean(),
  low_stock: z.boolean(),
  image_path: z.string().nullable(),
  brand_id: z.uuid().nullable().optional(),
  brand_name: z.string().nullable().optional(),
  /** Average stars from shoppers who bought it, one decimal; null until the first rating. */
  rating: z.number().min(1).max(5).nullable().optional(),
  rating_count: z.number().int().nonnegative().optional(),
  /** How many sizes of this product the same dukan has in stock (1 = just this one). */
  sizes: z.number().int().nonnegative().optional(),
  /** How soon the dukan selling it delivers. */
  eta_minutes: z.number().int().nullable().optional(),
  /** Picks the icon shown when the product has no photo. */
  category_slug: z.string().nullable().optional(),
  /** How many dukans that deliver here have it (lists across dukans show the best offer). */
  offers: z.number().int().nonnegative().optional(),
  /** Saved items only: whether its dukan delivers to the shopper's point (others always do). */
  delivers_here: z.boolean().optional(),
});
export type StorefrontProduct = z.infer<typeof storefrontProductSchema>;

/**
 * A list of products as customers see it: only products with a real photo. A product without
 * one is not shown at all (the owner's rule: no photo, no product on the shelf). The dukandar
 * still sees and sells it in their own app.
 */
export const shelfSchema = z
  .array(storefrontProductSchema)
  .transform((products) => products.filter((product) => Boolean(product.image_path)));

export const productSorts = ["relevance", "price_asc", "price_desc", "discount", "rating"] as const;
export type ProductSort = (typeof productSorts)[number];

/** One product up close: photos, the dukan's terms, its other sizes and similar products. */
export const productDetailSchema = z.object({
  product: storefrontProductSchema,
  description: z.string().nullable(),
  images: z.array(z.string()),
  category: z.object({ id: z.uuid(), name: z.string(), name_ur: z.string().nullable() }).nullable(),
  shop: z.object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    photo_path: z.string().nullable(),
    eta_minutes: z.number().int().nullable(),
    min_order_paisa: z.number().int().nonnegative(),
    delivery_fee_paisa: z.number().int().nonnegative(),
    free_delivery_above_paisa: z.number().int().nonnegative().nullable(),
    rating: z.number().min(1).max(5).nullable(),
    rating_count: z.number().int().nonnegative(),
    delivers_here: z.boolean(),
  }),
  sizes: shelfSchema,
  /** The same product at other dukans that deliver here, cheapest first. */
  offers: shelfSchema,
  similar: shelfSchema,
});
export type ProductDetail = z.infer<typeof productDetailSchema>;

/**
 * What goes with a product, from the same dukan so it comes in the same delivery. The first
 * `from_baskets` items are what other shoppers bought with it; the rest are the dukan's best
 * sellers from other aisles.
 */
export const boughtTogetherSchema = z.object({
  items: shelfSchema,
  from_baskets: z.number().int().nonnegative(),
});
export type BoughtTogether = z.infer<typeof boughtTogetherSchema>;

export const storefrontBrandSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  logo_path: z.string().nullable(),
  product_count: z.number().int(),
});
export type StorefrontBrand = z.infer<typeof storefrontBrandSchema>;

export const storefrontCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  slug: z.string(),
  image_path: z.string().nullable(),
  tint: z.string().nullable(),
  sort_order: z.number(),
  product_count: z.number().int(),
});
export type StorefrontCategory = z.infer<typeof storefrontCategorySchema>;

/** A dukan's delivery terms, as nearby_dukans and storefront_shop return them. */
const shopTerms = {
  is_live: z.boolean(),
  tagline: z.string().nullable(),
  eta_minutes: z.number().int().nullable(),
  min_order_paisa: z.number().int().nonnegative(),
  delivery_fee_paisa: z.number().int().nonnegative(),
  /** The part of the fee that is only for now (rain, a busy evening); 0 most of the time. */
  rush_fee_paisa: z.number().int().nonnegative().catch(0).default(0),
  free_delivery_above_paisa: z.number().int().nonnegative().nullable(),
  /** Average stars from delivered orders, one decimal; null until the first rating. */
  rating: z.number().min(1).max(5).nullable(),
  rating_count: z.number().int().nonnegative(),
  hours: shopHoursSchema,
};

export const deliveryZoneSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  /** The team has stopped delivery here for now (rain, a strike), with the reason if given. */
  paused: z.boolean().catch(false).default(false),
  reason: z.string().nullable().catch(null).default(null),
});
export type DeliveryZone = z.infer<typeof deliveryZoneSchema>;

export const shopReviewSchema = z.object({
  id: z.uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string(),
  created_at: z.string(),
});
export type ShopReview = z.infer<typeof shopReviewSchema>;

export const storefrontShopSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  address_line: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  photo_path: z.string().nullable(),
  cover_path: z.string().nullable().optional(),
  area_name: z.string().nullable(),
  area_name_ur: z.string().nullable(),
  reviews: z.array(shopReviewSchema),
  products: shelfSchema,
  ...shopTerms,
});
export type StorefrontShop = z.infer<typeof storefrontShopSchema>;

export const nearbyShopSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  address_line: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  photo_path: z.string().nullable(),
  area_name: z.string().nullable(),
  area_name_ur: z.string().nullable(),
  distance_m: z.number().nullable(),
  delivery_radius_m: z.number().int().optional(),
  ...shopTerms,
});
export type NearbyShop = z.infer<typeof nearbyShopSchema>;
