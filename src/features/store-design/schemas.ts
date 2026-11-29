import { z } from "zod";

export const brandThemes = ["green", "amber", "ocean", "brick", "teal", "plum"] as const;
export type BrandTheme = (typeof brandThemes)[number];

/** The aisle colour class for each theme: the same deep colours the home aisles use. */
export const themeClass: Record<BrandTheme, string> = {
  green: "bg-aisle-green",
  amber: "bg-aisle-amber",
  ocean: "bg-aisle-ocean",
  brick: "bg-aisle-brick",
  teal: "bg-aisle-teal",
  plum: "bg-aisle-plum",
};

export const shopDesignSchema = z.object({
  theme: z.enum(brandThemes),
  announcement: z.string().nullable(),
  gallery_paths: z.array(z.string()),
  products: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      image_path: z.string(),
      price_paisa: z.coerce.number().int(),
      featured: z.boolean(),
    }),
  ),
});
export type ShopDesign = z.infer<typeof shopDesignSchema>;

export const storefrontDesignSchema = z.object({
  theme: z.enum(brandThemes),
  announcement: z.string().nullable(),
  gallery_paths: z.array(z.string()),
});
export type StorefrontDesign = z.infer<typeof storefrontDesignSchema>;

export const orgBrandSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  theme: z.enum(brandThemes),
  description: z.string().nullable(),
  logo_path: z.string().nullable(),
  cover_path: z.string().nullable(),
  can_edit: z.boolean(),
});
export type OrgBrand = z.infer<typeof orgBrandSchema>;

export const saveDesignSchema = z.object({
  theme: z.enum(brandThemes),
  announcement: z.string().trim().max(280),
  galleryPaths: z.array(z.string().max(300)).max(8),
  featured: z.array(z.uuid()).max(8),
});

export const saveBrandSchema = z.object({
  theme: z.enum(brandThemes),
  description: z.string().trim().max(500),
  logoPath: z.string().max(300).optional(),
  coverPath: z.string().max(300).optional(),
});
