import "server-only";
import { z } from "zod";
import {
  type Score,
  scoreBands,
  scorecardSchema,
  scoreRuleSchema,
  scoreSchema,
} from "@/features/shop-report/score";
import { read } from "../core/rpc";
import { limitKinds } from "../crm/schemas";

const rowSchema = scoreSchema.extend({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  photo_path: z.string().nullable(),
  area: z.string().nullable(),
  area_ur: z.string().nullable(),
  is_live: z.boolean(),
  /** The same number of days before. */
  score_before: z.number().nullable(),
  /** How often it closed by itself after missing orders. */
  closings: z.number(),
});
export type ScoreRow = z.infer<typeof rowSchema>;

export const getScorecards = (filter: { from: string; to: string; area: string | null }) =>
  read(
    "admin_scorecards",
    { p_from: filter.from, p_to: filter.to, p_area: filter.area },
    z.object({
      rule: scoreRuleSchema,
      totals: scoreSchema,
      previous: scoreSchema,
      rows: z.array(rowSchema),
    }),
  );

export const getScorecard = (shopId: string) =>
  read("admin_scorecard", { p_shop_id: shopId }, scorecardSchema);

export const bandViews = ["all", ...scoreBands] as const;
export type BandView = (typeof bandViews)[number];

export const scoreSorts = ["worst", "best", "orders"] as const;
export type ScoreSort = (typeof scoreSorts)[number];

/** Dukans without a score stay at the end, whichever way round. */
export function sorted(rows: ScoreRow[], sort: ScoreSort): ScoreRow[] {
  const by = (row: Score) => row.score ?? (sort === "worst" ? 101 : -1);
  return [...rows].sort((a, b) =>
    sort === "orders"
      ? b.orders - a.orders
      : (sort === "worst" ? by(a) - by(b) : by(b) - by(a)) || b.orders - a.orders,
  );
}

export const riskViews = ["often", "own"] as const;
export type RiskView = (typeof riskViews)[number];
export const RISKY_PER_PAGE = 50;

const riskSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  orders: z.number(),
  delivered: z.number(),
  cancelled: z.number(),
  /** On the way already, and nobody took it. */
  not_taken: z.number(),
  lost_paisa: z.number(),
  last_at: z.string().nullable(),
  limits: z.enum(limitKinds),
  order_paisa: z.number().nullable(),
  open_orders: z.number().nullable(),
  blocked: z.boolean(),
});
export type RiskRow = z.infer<typeof riskSchema>;

export const getRisky = (view: RiskView, page = 1, size = RISKY_PER_PAGE) =>
  read(
    "admin_risky",
    { p_view: view, p_limit: size, p_offset: (page - 1) * size },
    z.object({ total: z.number(), rows: z.array(riskSchema) }),
  );
