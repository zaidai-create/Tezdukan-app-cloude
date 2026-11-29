import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  orgBrandSchema,
  shopDesignSchema,
  storefrontDesignSchema,
  type OrgBrand,
  type ShopDesign,
  type StorefrontDesign,
} from "./schemas";

export async function getShopDesign(shopId: string): Promise<ShopDesign> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("shop_design", { p_shop_id: shopId });
  if (error) throw new Error(error.message);
  return shopDesignSchema.parse(data);
}

/** What a shopper sees of a dukan's design; a plain look if anything is missing. */
export async function getStorefrontDesign(slug: string): Promise<StorefrontDesign> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("storefront_shop_design", { p_slug: slug });
  const parsed = storefrontDesignSchema.safeParse(data);
  if (error || !parsed.success) return { theme: "green", announcement: null, gallery_paths: [] };
  return parsed.data;
}

export async function getOrgBrand(orgId: string): Promise<OrgBrand | null> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("org_brand", { p_org_id: orgId });
  if (error) throw new Error(error.message);
  const parsed = orgBrandSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
