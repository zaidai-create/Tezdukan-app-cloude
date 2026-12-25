import "server-only";
import { z } from "zod";
import { shopHoursSchema } from "@/features/storefront/hours";
import { brandThemes } from "@/features/store-design/schemas";
import { read } from "../core/rpc";
import { daySchema, memberSchema } from "../core/shapes";

export const shopViews = [
  "all",
  "live",
  "offline",
  "pending",
  "suspended",
  "rejected",
  "featured",
] as const;
export type ShopView = (typeof shopViews)[number];
export const shopSorts = ["new", "sales", "name"] as const;
export type ShopSort = (typeof shopSorts)[number];
export const SHOPS_PER_PAGE = 40;

const shopRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  tier: z.string(),
  kind: z.string(),
  phone: z.string().nullable(),
  photo_path: z.string().nullable(),
  area: z.string().nullable(),
  created_at: z.string(),
  owner_name: z.string().nullable(),
  is_live: z.boolean(),
  paused_reason: z.string().nullable(),
  is_featured: z.boolean(),
  orders_30d: z.number(),
  sales_30d: z.number(),
});
export type ShopRow = z.infer<typeof shopRowSchema>;

export type ShopFilter = {
  query?: string;
  view: ShopView;
  area: string | null;
  sort: ShopSort;
};

export const getShops = (filter: ShopFilter, page = 1, size = SHOPS_PER_PAGE) =>
  read(
    "admin_shop_list",
    {
      p_query: filter.query,
      p_view: filter.view,
      p_area: filter.area,
      p_sort: filter.sort,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      counts: z.record(z.enum(shopViews), z.number()),
      total: z.number(),
      rows: z.array(shopRowSchema),
    }),
  );

const termsSchema = z.object({
  delivery_fee_paisa: z.number(),
  free_delivery_above_paisa: z.number(),
  min_order_paisa: z.number(),
  eta_minutes: z.number(),
});

const shopSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  kind: z.string(),
  tier: z.string(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  description: z.string().nullable(),
  address_line: z.string().nullable(),
  area_id: z.uuid().nullable(),
  area: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  photo_path: z.string().nullable(),
  cover_path: z.string().nullable(),
  ntn: z.string().nullable(),
  strn: z.string().nullable(),
  created_at: z.string(),
  approved_at: z.string().nullable(),
  rejection_reason: z.string().nullable(),
  has_documents: z.boolean(),
  owner: z
    .object({
      id: z.uuid(),
      name: z.string().nullable(),
      phone: z.string().nullable(),
      last_seen_at: z.string().nullable(),
      blocked: z.boolean(),
    })
    .nullable(),
  storefront: z.object({
    is_live: z.boolean(),
    wants_live: z.boolean(),
    paused_reason: z.string().nullable(),
    tagline: z.string().nullable(),
    announcement: z.string().nullable(),
    theme: z.enum(brandThemes).catch("green"),
    gallery_paths: z.array(z.string()),
    delivery_radius_m: z.number(),
    serves_all_city: z.boolean(),
    accept_orders_when_closed: z.boolean(),
    timings: z.record(z.string(), z.unknown()),
    hours: shopHoursSchema,
  }),
  terms: z.object({
    by: z.enum(["dukan", "platform", "admin"]),
    now: termsSchema,
    deal: z.object({
      delivery_fee_paisa: z.number().nullable(),
      free_delivery_above_paisa: z.number().nullable(),
      min_order_paisa: z.number().nullable(),
      eta_minutes: z.number().nullable(),
      commission_bps: z.number().nullable(),
    }),
    /** What a dukan without a deal of its own pays. */
    commission_bps: z.number(),
    is_featured: z.boolean(),
    note: z.string().nullable(),
  }),
  stats: z.object({
    orders_30d: z.number(),
    sales_30d: z.number(),
    orders: z.number(),
    sales: z.number(),
    cancelled: z.number(),
    customers: z.number(),
    accept_minutes: z.number().nullable(),
  }),
  products: z.object({ all: z.number(), visible: z.number(), out: z.number() }),
  rating: z.object({ average: z.number().nullable(), count: z.number() }),
  series: z.array(daySchema),
  staff: z.array(memberSchema),
});
export type AdminShop = z.infer<typeof shopSchema>;

export const getShop = (id: string) => read("admin_shop", { p_id: id }, shopSchema.nullable());

export const shelfViews = ["all", "visible", "hidden", "out", "removed"] as const;
export type ShelfView = (typeof shelfViews)[number];
export const SHELF_PER_PAGE = 40;

const shelfRowSchema = z.object({
  id: z.uuid(),
  master_product_id: z.uuid().nullable(),
  name: z.string(),
  name_ur: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  selling_price_paisa: z.number().nullable(),
  mrp_paisa: z.number().nullable(),
  qty_on_hand: z.number(),
  is_loose: z.boolean(),
  is_visible_online: z.boolean(),
  is_active: z.boolean(),
  category_id: z.uuid().nullable(),
  category: z.string().nullable(),
  brand_id: z.uuid().nullable(),
  image_path: z.string().nullable(),
});

export const getShelf = (
  shopId: string,
  { query, view }: { query?: string; view: ShelfView },
  page = 1,
  size = SHELF_PER_PAGE,
) =>
  read(
    "admin_shop_products",
    {
      p_shop_id: shopId,
      p_query: query,
      p_view: view,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      counts: z.record(z.enum(shelfViews), z.number()),
      total: z.number(),
      rows: z.array(shelfRowSchema),
    }),
  );
