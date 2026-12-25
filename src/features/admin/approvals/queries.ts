"use client";

import { useQuery } from "@tanstack/react-query";
import { getDocuments } from "./actions";

/** Registration documents, fetched when someone asks to see them. */
export function useDocuments(entity: "shop" | "org", id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "documents", entity, id],
    queryFn: async () => {
      const answer = await getDocuments(entity, id);
      if (!answer.ok) throw new Error(answer.error);
      return answer.documents;
    },
    enabled,
    // The links stop working after 10 minutes; ask for new ones well before that.
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
  });
}
