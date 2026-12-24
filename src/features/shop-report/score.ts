import { z } from "zod";

/** good and poor start where the team says (settings group "quality"); few: too few orders to judge. */
export const scoreBands = ["good", "watch", "poor", "few"] as const;
export type ScoreBand = (typeof scoreBands)[number];

export const scoreSchema = z.object({
  orders: z.number(),
  delivered: z.number(),
  rejected: z.number(),
  /** Nobody answered in time, so the order was cancelled by itself. */
  missed: z.number(),
  /** Cancelled by the dukan's own people. */
  dropped: z.number(),
  answer_minutes: z.number().nullable(),
  answer_share: z.number().nullable(),
  door_minutes: z.number().nullable(),
  time_share: z.number().nullable(),
  kept_share: z.number().nullable(),
  rating: z.number().nullable(),
  ratings: z.number(),
  score: z.number().nullable(),
  band: z.enum(scoreBands),
});
export type Score = z.infer<typeof scoreSchema>;

export const scoreRuleSchema = z.object({
  good_score: z.number(),
  poor_score: z.number(),
  least_orders: z.number(),
  answer_minutes: z.number(),
  door_minutes: z.number(),
});
export type ScoreRule = z.infer<typeof scoreRuleSchema>;

export const scorecardSchema = z.object({
  rule: scoreRuleSchema,
  /** The last thirty days, and the thirty before. Null without orders. */
  now: scoreSchema.nullable(),
  before: scoreSchema.nullable(),
  closings: z.number(),
});
export type Scorecard = z.infer<typeof scorecardSchema>;

/** Points a part can bring, as in private.shop_scores(). */
export const scoreWeights = { kept: 40, time: 25, stars: 20, answer: 15 } as const;
export type ScorePart = keyof typeof scoreWeights;
export const scoreParts = Object.keys(scoreWeights) as ScorePart[];

/** How much of a part's points there are, 0 to 1. Null: nothing to measure yet. */
export function shareOf(score: Score, part: ScorePart): number | null {
  if (part === "kept") return score.kept_share;
  if (part === "time") return score.time_share;
  if (part === "answer") return score.answer_share;
  return score.rating === null ? null : (score.rating - 1) / 4;
}

/** The part that costs the most points; null when nothing costs more than two. */
export function weakestPart(score: Score): ScorePart | null {
  const lost = scoreParts
    .map((part) => ({ part, points: scoreWeights[part] * (1 - (shareOf(score, part) ?? 1)) }))
    .sort((a, b) => b.points - a.points)[0];
  return lost && lost.points > 2 ? lost.part : null;
}
