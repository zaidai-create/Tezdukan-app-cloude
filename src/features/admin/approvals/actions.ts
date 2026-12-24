"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { adminErrorKey, type AdminErrorKey } from "../core/types";
import { documentsSchema } from "../core/shapes";
import { documentPaths, documentViews, signDocuments } from "./data";
import type { DocumentViews } from "./types";

const askedSchema = z.object({ entity: z.enum(["shop", "org"]), id: z.uuid() });
const taxSchema = z.object({ ntn: z.string().nullable(), strn: z.string().nullable() });

/**
 * What a dukan or distributor sent when it registered, opened on purpose and only by the people
 * desk (RLS on the table and on the files).
 */
export async function getDocuments(
  entity: "shop" | "org",
  id: string,
): Promise<{ ok: true; documents: DocumentViews | null } | { ok: false; error: AdminErrorKey }> {
  await requireRole("admin", "/admin/approvals");
  const asked = askedSchema.safeParse({ entity, id });
  if (!asked.success) return { ok: false, error: "invalid" };
  const supabase = await getSupabaseServerClient();
  const [documents, tax] = await Promise.all([
    supabase
      .from("registration_documents")
      .select("cnic_number, cnic_front_path, cnic_back_path, place_photo_path")
      .eq(asked.data.entity === "shop" ? "shop_id" : "org_id", asked.data.id)
      .maybeSingle(),
    asked.data.entity === "shop"
      ? supabase.from("shops").select("ntn, strn").eq("id", asked.data.id).maybeSingle()
      : supabase.from("organizations").select("ntn, strn").eq("id", asked.data.id).maybeSingle(),
  ]);
  if (documents.error) return { ok: false, error: adminErrorKey(documents.error.message) };
  const row = documentsSchema.nullable().safeParse(documents.data);
  if (!row.success) return { ok: false, error: "generic" };
  if (!row.data) return { ok: true, documents: null };
  const signed = await signDocuments(documentPaths(row.data));
  const numbers = taxSchema.safeParse(tax.data);
  return {
    ok: true,
    documents: documentViews(
      { documents: row.data, ...(numbers.success ? numbers.data : { ntn: null, strn: null }) },
      signed,
    ),
  };
}
