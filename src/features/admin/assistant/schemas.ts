import { z } from "zod";
import { memoSchema } from "./veil";

/** What Tez answers in the panel, and what the browser keeps for the next question. */

const lineSchema = z.object({
  field: z.string(),
  label: z.string(),
  before: z.string().nullable(),
  after: z.string(),
});

/** A change written down and waiting for a tap. */
export const cardSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  lines: z.array(lineSchema),
  /** For later: when, in words. */
  at: z.string().nullable(),
  /** Reaches many phones, or shuts something: the button says so. */
  strong: z.boolean(),
});
export type TezCard = z.infer<typeof cardSchema>;

export const historySchema = z
  .array(z.object({ role: z.enum(["user", "munshi"]), text: z.string().trim().min(1).max(4000) }))
  .max(16);

export const askSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  screen: z.string().max(200).default("/admin"),
  history: historySchema.default([]),
  memo: memoSchema.optional(),
});
export type Ask = z.infer<typeof askSchema>;

export const answerSchema = z.object({
  reply: z.string(),
  links: z.array(z.object({ href: z.string().startsWith("/admin"), label: z.string() })),
  cards: z.array(cardSchema),
  memo: memoSchema,
  /** The question and the answer as the AI company saw them: the history of the next one. */
  heard: z.string(),
  said: z.string(),
});
export type TezAnswer = z.infer<typeof answerSchema>;

export const tezErrors = [
  "ai_not_configured",
  "agent_unavailable",
  "assistant_off",
  "busy",
  "rate_limited",
  "panel_locked",
  "not_allowed",
] as const;
export type TezError = (typeof tezErrors)[number];
