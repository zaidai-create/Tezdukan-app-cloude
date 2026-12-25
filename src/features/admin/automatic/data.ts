import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";

const giftSchema = z.object({
  /** How many people it is for at this moment. */
  now: z.number(),
  sent: z.number(),
  used: z.number(),
  off_paisa: z.number(),
  sales_paisa: z.number(),
});
const taskSchema = z.object({
  now: z.number(),
  made: z.number(),
  done: z.number(),
  /** An order came after it. */
  better: z.number(),
});
const resultsSchema = z.object({
  gifts: z.object({ welcome: giftSchema, back: giftSchema, thanks: giftSchema }),
  tasks: z.object({ dukan_new: taskSchema, dukan_quiet: taskSchema, review_bad: taskSchema }),
  dues: z.object({
    now: z.number(),
    sent: z.number(),
    dukans: z.number(),
    paid_paisa: z.number(),
  }),
});
export type RuleResults = z.infer<typeof resultsSchema>;

/** What each rule did in the last 30 days, and whom it is for now. */
export const getRuleResults = () => read("admin_rules", {}, resultsSchema);
