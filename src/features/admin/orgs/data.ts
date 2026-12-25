import "server-only";
import { z } from "zod";
import { brandThemes } from "@/features/store-design/schemas";
import { read } from "../core/rpc";
import { daySchema, memberSchema } from "../core/shapes";

export const orgViews = ["all", "approved", "pending", "suspended", "rejected"] as const;
export type OrgView = (typeof orgViews)[number];
export const ORGS_PER_PAGE = 40;

const orgRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  phone: z.string().nullable(),
  logo_path: z.string().nullable(),
  area: z.string().nullable(),
  created_at: z.string(),
  orders_30d: z.number(),
  sales_30d: z.number(),
  dukans_30d: z.number(),
});

export const getOrgs = (
  { query, view }: { query?: string; view: OrgView },
  page = 1,
  size = ORGS_PER_PAGE,
) =>
  read(
    "admin_org_list",
    { p_query: query, p_view: view, p_limit: size, p_offset: (page - 1) * size },
    z.object({
      counts: z.record(z.enum(orgViews), z.number()),
      total: z.number(),
      rows: z.array(orgRowSchema),
    }),
  );

const orgSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  legal_name: z.string().nullable(),
  description: z.string().nullable(),
  status: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address_line: z.string().nullable(),
  area_id: z.uuid().nullable(),
  area: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  /** Empty: every area. */
  served_area_ids: z.array(z.uuid()),
  logo_path: z.string().nullable(),
  cover_path: z.string().nullable(),
  ntn: z.string().nullable(),
  strn: z.string().nullable(),
  theme: z.enum(brandThemes).catch("green"),
  min_order_paisa: z.number(),
  delivery_fee_paisa: z.number(),
  free_delivery_above_paisa: z.number(),
  created_at: z.string(),
  approved_at: z.string().nullable(),
  rejection_reason: z.string().nullable(),
  has_documents: z.boolean(),
  products: z.object({ all: z.number(), active: z.number() }),
  dukans: z.number(),
  stats: z.object({
    orders_30d: z.number(),
    sales_30d: z.number(),
    orders: z.number(),
    sales: z.number(),
    cancelled: z.number(),
    rating: z.number().nullable(),
  }),
  series: z.array(daySchema),
  members: z.array(memberSchema),
});
export type AdminOrg = z.infer<typeof orgSchema>;

export const getOrg = (id: string) => read("admin_org", { p_id: id }, orgSchema.nullable());

export const orgShelfViews = ["all", "active", "off"] as const;
export type OrgShelfView = (typeof orgShelfViews)[number];
export const ORG_SHELF_PER_PAGE = 40;

const orgShelfRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  trade_price_paisa: z.number().nullable(),
  mrp_paisa: z.number().nullable(),
  is_active: z.boolean(),
  category_id: z.uuid().nullable(),
  category: z.string().nullable(),
  brand_id: z.uuid().nullable(),
  description: z.string().nullable(),
  master_product_id: z.uuid().nullable(),
  image_path: z.string().nullable(),
});

export const getOrgShelf = (
  orgId: string,
  { query, view }: { query?: string; view: OrgShelfView },
  page = 1,
  size = ORG_SHELF_PER_PAGE,
) =>
  read(
    "admin_org_products",
    { p_org_id: orgId, p_query: query, p_view: view, p_limit: size, p_offset: (page - 1) * size },
    z.object({
      counts: z.record(z.enum(orgShelfViews), z.number()),
      total: z.number(),
      rows: z.array(orgShelfRowSchema),
    }),
  );
