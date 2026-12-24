"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { findGaps } from "./actions";

/** What this dukan does not sell yet, a page at a time. */
export function useGaps(shop: string, query: string, category: string | null, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ["admin", "gaps", shop, query, category],
    queryFn: ({ pageParam }) => findGaps({ shop, query, category, from: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const seen = pages.reduce((sum, page) => sum + page.rows.length, 0);
      return seen < last.total && last.rows.length > 0 ? seen : undefined;
    },
    enabled,
    placeholderData: keepPreviousData,
    // The shelf changes as products are put on it.
    staleTime: 0,
  });
}
