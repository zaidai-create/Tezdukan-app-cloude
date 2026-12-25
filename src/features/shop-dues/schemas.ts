import { z } from "zod";

export const dueKinds = [
  "commission",
  "coupon",
  "rider",
  "payment",
  "payout",
  "adjustment",
] as const;
export type DueKind = (typeof dueKinds)[number];

/** One line in the book between TezDukan and a dukan. Plus = the dukan owes TezDukan. */
export const dueRowSchema = z.object({
  id: z.uuid(),
  kind: z.enum(dueKinds),
  amount_paisa: z.number().int(),
  base_paisa: z.number().int().nullable(),
  rate_bps: z.number().int().nullable(),
  method: z.string().nullable(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  happened_on: z.string(),
  created_at: z.string(),
  voided: z.boolean(),
  customer_order_id: z.uuid().nullable(),
  order_number: z.string().nullable(),
  by_name: z.string().nullable().optional(),
});
export type DueRow = z.infer<typeof dueRowSchema>;

export const myDuesSchema = z.object({
  rate_bps: z.number().int(),
  balance_paisa: z.number().int(),
  rows: z.array(dueRowSchema),
});
export type MyDues = z.infer<typeof myDuesSchema>;
