"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

const SAVED_KEY = ["storefront", "saved-ids"] as const;

const savedRowsSchema = z.array(z.object({ inventory_id: z.uuid() }));

async function fetchSavedIds(): Promise<Set<string>> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("saved_products")
    .select("inventory_id")
    .not("saved_at", "is", null)
    .limit(500);
  if (error) throw new Error(error.message);
  return new Set(savedRowsSchema.parse(data).map((row) => row.inventory_id));
}

/** Which products the shopper has saved (RLS: their own rows only). */
export function useSavedIds() {
  return useQuery({ queryKey: SAVED_KEY, queryFn: fetchSavedIds, staleTime: 5 * 60_000 });
}

/**
 * Save or unsave a product. The heart changes at once and changes back if the server says no;
 * the caller shows the toast.
 */
export function useToggleSaved() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (inventoryId: string) => {
      const { data, error } = await getSupabaseBrowserClient().rpc("toggle_saved_product", {
        p_inventory_id: inventoryId,
      });
      if (error) throw new Error(error.message);
      return z.boolean().parse(data);
    },
    onMutate: async (inventoryId) => {
      await queryClient.cancelQueries({ queryKey: SAVED_KEY });
      const previous = queryClient.getQueryData<Set<string>>(SAVED_KEY);
      const next = new Set(previous);
      if (next.has(inventoryId)) next.delete(inventoryId);
      else next.add(inventoryId);
      queryClient.setQueryData(SAVED_KEY, next);
      return { previous };
    },
    onError: (_error, _inventoryId, context) => {
      queryClient.setQueryData(SAVED_KEY, context?.previous ?? new Set<string>());
    },
    onSuccess: (saved, inventoryId) => {
      queryClient.setQueryData<Set<string>>(SAVED_KEY, (current) => {
        const next = new Set(current);
        if (saved) next.add(inventoryId);
        else next.delete(inventoryId);
        return next;
      });
    },
  });
}
