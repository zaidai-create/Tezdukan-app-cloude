"use server";

import { refresh } from "next/cache";
import { requireDistributor } from "@/features/distributor/data";
import { requireDukan } from "@/features/ordering/data";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { saveBrandSchema, saveDesignSchema, type BrandTheme } from "./schemas";

export type DesignError =
  "invalid" | "invalid_photo" | "too_many" | "not_allowed" | "rate_limited" | "generic";
export type DesignResult = { ok: true } | { ok: false; error: DesignError };

const known: readonly DesignError[] = ["invalid_photo", "too_many", "not_allowed", "rate_limited"];
const fail = (message: string): DesignResult => ({
  ok: false,
  error: (known as readonly string[]).includes(message) ? (message as DesignError) : "generic",
});

export async function saveShopDesign(input: {
  theme: BrandTheme;
  announcement: string;
  galleryPaths: string[];
  featured: string[];
}): Promise<DesignResult> {
  const parsed = saveDesignSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { shopId } = await requireDukan("/dukan/store/design");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_shop_design", {
    p_shop_id: shopId,
    p_theme: parsed.data.theme,
    p_announcement: parsed.data.announcement,
    p_gallery_paths: parsed.data.galleryPaths,
    p_featured: parsed.data.featured,
  });
  if (error) return fail(error.message);
  refresh();
  return { ok: true };
}

export async function saveOrgBrand(input: {
  theme: BrandTheme;
  description: string;
  logoPath?: string;
  coverPath?: string;
}): Promise<DesignResult> {
  const parsed = saveBrandSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { orgId } = await requireDistributor("/distributor/brand");
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.rpc("update_org_brand", {
    p_org_id: orgId,
    p_theme: parsed.data.theme,
    p_description: parsed.data.description,
    p_logo_path: parsed.data.logoPath,
    p_cover_path: parsed.data.coverPath,
  });
  if (error) return fail(error.message);
  refresh();
  return { ok: true };
}
