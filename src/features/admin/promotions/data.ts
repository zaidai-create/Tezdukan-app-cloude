import "server-only";
import { cache } from "react";
import { z } from "zod";
import type { Option } from "../core/fields";
import { read } from "../core/rpc";

const stateSchema = z.enum(["on", "off", "later", "ended", "used_up"]);
export type PromotionState = z.infer<typeof stateSchema>;

const bannerSchema = z.object({
  id: z.string(),
  title: z.string(),
  title_ur: z.string().nullable(),
  subtitle: z.string().nullable(),
  image_path: z.string(),
  link: z.string().nullable(),
  placement: z.string(),
  area_ids: z.array(z.string()),
  segments: z.array(z.string()),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  is_active: z.boolean(),
  sort_order: z.number(),
  state: stateSchema,
});
export type AdminBanner = z.infer<typeof bannerSchema>;

/** The two places of the app that show banners. */
export const bannerPlaces = ["customer_home", "dukan_home"] as const;
export type BannerPlace = (typeof bannerPlaces)[number];

const schemeSchema = z.object({
  id: z.string(),
  name: z.string(),
  name_ur: z.string().nullable(),
  description: z.string().nullable(),
  kind: z.string(),
  org: z.string(),
  org_id: z.string(),
  is_active: z.boolean(),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  state: stateSchema,
});
export type AdminScheme = z.infer<typeof schemeSchema>;

const promotionsSchema = z.object({
  banners: z.array(bannerSchema),
  featured: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      photo_path: z.string().nullable(),
      area: z.string().nullable(),
    }),
  ),
  schemes: z.array(schemeSchema),
  /** To choose from: which dukan a coupon is for, or where a banner leads. */
  dukans: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      area: z.string().nullable(),
    }),
  ),
  orgs: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type Promotions = z.infer<typeof promotionsSchema>;

export const getPromotions = cache(() => read("admin_promotions", {}, promotionsSchema));

export const dukanOptions = ({ dukans }: Promotions): Option[] =>
  dukans.map((dukan) => ({
    value: dukan.id,
    label: dukan.name,
    ...(dukan.area ? { hint: dukan.area } : null),
  }));

/** Why the panel made a coupon by itself or for a person. */
const madeFor = ["group", "sorry", "welcome", "back", "thanks"] as const;

const couponSchema = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
  title_ur: z.string().nullable(),
  kind: z.enum(["percent", "amount", "free_delivery"]),
  percent: z.number().nullable(),
  amount_paisa: z.number().nullable(),
  max_discount_paisa: z.number().nullable(),
  min_order_paisa: z.number(),
  total_limit: z.number().nullable(),
  per_person_limit: z.number(),
  first_order_only: z.boolean(),
  shop_ids: z.array(z.string()),
  area_ids: z.array(z.string()),
  paid_by: z.enum(["platform", "dukan"]),
  is_listed: z.boolean(),
  is_active: z.boolean(),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  state: stateSchema,
  uses: z.number(),
  given_paisa: z.number(),
  shops: z.array(z.object({ id: z.string(), name: z.string() })),
  made_for: z.enum(madeFor).nullable(),
  /** Works only for some people: how many, and who if it is one person. */
  only_chosen: z.boolean(),
  people: z.number().nullable(),
  person: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type AdminCoupon = z.infer<typeof couponSchema>;

export const getCoupons = cache(() => read("admin_coupons", {}, z.array(couponSchema)));
