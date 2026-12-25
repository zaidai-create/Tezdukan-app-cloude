import "server-only";
import { cache } from "react";
import { z } from "zod";
import type { Option } from "../core/fields";
import { read } from "../core/rpc";

const aliasSchema = z.object({ id: z.uuid(), alias: z.string() });
export type Alias = z.infer<typeof aliasSchema>;

const categorySchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  slug: z.string(),
  name: z.string(),
  name_ur: z.string().nullable(),
  image_path: z.string().nullable(),
  tint: z.string().nullable(),
  sort_order: z.number(),
  is_active: z.boolean(),
  products: z.number(),
  aliases: z.array(aliasSchema),
});
export type AdminCategory = z.infer<typeof categorySchema>;

const brandSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  name_ur: z.string().nullable(),
  manufacturer: z.string().nullable(),
  logo_path: z.string().nullable(),
  sort_order: z.number(),
  is_active: z.boolean(),
  products: z.number(),
  aliases: z.array(aliasSchema),
});
export type AdminBrand = z.infer<typeof brandSchema>;

/** Every category and brand, once per request. */
export const getShelves = cache(() =>
  read(
    "admin_shelves",
    {},
    z.object({ categories: z.array(categorySchema), brands: z.array(brandSchema) }),
  ),
);
export type Shelves = Awaited<ReturnType<typeof getShelves>>;

/** Categories to choose from: a sub-category says which one it is in. */
export function categoryOptions({ categories }: Shelves): Option[] {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  return categories.map((category) => ({
    value: category.id,
    label: category.name,
    hint: category.parent_id ? names.get(category.parent_id) : undefined,
  }));
}

export const brandOptions = ({ brands }: Shelves): Option[] =>
  brands.map((brand) => ({
    value: brand.id,
    label: brand.name,
    hint: brand.name_ur ?? undefined,
  }));

export const productViews = ["all", "no_photo", "no_urdu", "no_price", "hidden"] as const;
export type ProductView = (typeof productViews)[number];

const productRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  mrp_paisa: z.number().nullable(),
  barcode: z.string().nullable(),
  image_path: z.string().nullable(),
  is_active: z.boolean(),
  category_id: z.uuid().nullable(),
  category: z.string().nullable(),
  brand_id: z.uuid().nullable(),
  brand: z.string().nullable(),
  dukans: z.number(),
});
export type ProductRow = z.infer<typeof productRowSchema>;

export const PRODUCTS_PER_PAGE = 40;

export type ProductFilter = {
  query?: string;
  view: ProductView;
  category: string | null;
  brand: string | null;
};

export const getProducts = (filter: ProductFilter, page = 1, size = PRODUCTS_PER_PAGE) =>
  read(
    "admin_products",
    {
      p_query: filter.query,
      p_view: filter.view,
      p_category: filter.category,
      p_brand: filter.brand,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      counts: z.record(z.enum(productViews), z.number()),
      total: z.number(),
      rows: z.array(productRowSchema),
    }),
  );

const productSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  brand_id: z.uuid().nullable(),
  category_id: z.uuid().nullable(),
  brand: z.string().nullable(),
  category: z.string().nullable(),
  barcode: z.string().nullable(),
  sku: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  net_quantity: z.number().nullable(),
  net_unit: z.string().nullable(),
  units_per_carton: z.number().nullable(),
  mrp_paisa: z.number().nullable(),
  description: z.string().nullable(),
  image_path: z.string().nullable(),
  is_active: z.boolean(),
  aliases: z.array(aliasSchema),
  photos: z.array(z.object({ id: z.uuid(), path: z.string() })),
  dukans: z.object({
    count: z.number(),
    lowest_paisa: z.number().nullable(),
    highest_paisa: z.number().nullable(),
  }),
  distributors: z.number(),
});
export type AdminProduct = z.infer<typeof productSchema>;

export const getProduct = (id: string) =>
  read("admin_product", { p_id: id }, productSchema.nullable());
