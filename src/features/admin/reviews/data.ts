import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";

export const reviewViews = ["all", "low", "words", "hidden"] as const;
export type ReviewView = (typeof reviewViews)[number];
export const REVIEWS_PER_PAGE = 30;

const reviewSchema = z.object({
  id: z.string(),
  rating: z.number(),
  comment: z.string().nullable(),
  is_published: z.boolean(),
  response: z.string().nullable(),
  responded_at: z.string().nullable(),
  created_at: z.string(),
  shop_id: z.string().nullable(),
  org_id: z.string().nullable(),
  target: z.string().nullable(),
  customer_order_id: z.string().nullable(),
  reviewer: z.string().nullable(),
});
export type AdminReview = z.infer<typeof reviewSchema>;

const reviewsSchema = z.object({
  counts: z.record(z.string(), z.number()),
  average: z.number().nullable(),
  total: z.number(),
  rows: z.array(reviewSchema),
});

export const getReviews = (
  filter: { query?: string; view: ReviewView; shop?: string },
  page: number,
) =>
  read(
    "admin_reviews",
    {
      p_query: filter.query,
      p_view: filter.view,
      p_shop_id: filter.shop,
      p_limit: REVIEWS_PER_PAGE,
      p_offset: (page - 1) * REVIEWS_PER_PAGE,
    },
    reviewsSchema,
  );
