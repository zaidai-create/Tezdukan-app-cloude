"use server";

import { requireRole } from "@/lib/auth/session";
import { formatPkMobile } from "@/lib/phone";
import { read } from "../core/rpc";
import { type FoundItem, foundSchema } from "./schemas";

/** The Ctrl+K search: any dukan, distributor, person, order, product, brand or area. */
export async function findAnything(query: string): Promise<FoundItem[]> {
  await requireRole("admin", "/admin");
  const wanted = String(query).trim().slice(0, 80);
  if (wanted.length < 2) return [];
  const found = await read("admin_find", { p_query: wanted, p_each: 4 }, foundSchema);
  return found.map((item) => ({
    ...item,
    title: spoken(item.title),
    subtitle: item.subtitle && spoken(item.subtitle),
  }));
}

/** Numbers the way people say them: 0300 1234567. */
const spoken = (text: string) => text.replace(/\+92\d{10}/g, formatPkMobile);
