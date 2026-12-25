import { z } from "zod";
import { dueRowSchema } from "@/features/shop-dues/schemas";
import { dayOf } from "../core/period";

/** What the team writes in a dukan's book by hand; commission and coupons come from orders. */
export const entryKinds = ["payment", "payout", "adjustment"] as const;
export type EntryKind = (typeof entryKinds)[number];
export const isEntryKind = (kind: string): kind is EntryKind =>
  (entryKinds as readonly string[]).includes(kind);

/** How money changed hands (the payment_method enum). */
export const payMethods = [
  "cash",
  "jazzcash",
  "easypaisa",
  "raast",
  "bank_transfer",
  "cheque",
  "card",
] as const;

export const entrySchema = z.object({
  shop: z.uuid(),
  kind: z.enum(entryKinds),
  /** Plus or minus only for a correction: plus makes the dukan owe more. */
  amount: z.number().int(),
  method: z.enum(payMethods).nullable(),
  reference: z.string().trim().max(60).nullable(),
  note: z.string().trim().max(300).nullable(),
  on: z.string().refine((day) => dayOf(day) !== null),
});
export type Entry = z.input<typeof entrySchema>;

/** What an entry does to the balance: a payment lowers it, a payout raises it. */
export const effectOf = ({ kind, amount }: Pick<Entry, "kind" | "amount">): number =>
  kind === "payment" ? -amount : amount;

const dukanMoneySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  area: z.string().nullable(),
  rate_bps: z.number(),
  orders: z.number(),
  sales_paisa: z.number(),
  cash_paisa: z.number(),
  delivery_paisa: z.number(),
  discount_paisa: z.number(),
  commission_paisa: z.number(),
  coupon_paisa: z.number(),
  received_paisa: z.number(),
  paid_out_paisa: z.number(),
  /** Today, whatever the period. Plus: the dukan owes TezDukan. */
  balance_paisa: z.number(),
});
export type DukanMoney = z.infer<typeof dukanMoneySchema>;

export const moneySchema = z.object({
  from: z.string(),
  to: z.string(),
  commission_bps: z.number(),
  totals: z.object({
    orders: z.number(),
    sales_paisa: z.number(),
    cash_paisa: z.number(),
    delivery_paisa: z.number(),
    discount_paisa: z.number(),
    commission_paisa: z.number(),
    coupon_paisa: z.number(),
    received_paisa: z.number(),
    paid_out_paisa: z.number(),
    to_collect_paisa: z.number(),
    to_pay_paisa: z.number(),
  }),
  dukans: z.array(dukanMoneySchema),
});

export const bookSchema = z.object({
  shop: z.object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
  }),
  rate_bps: z.number(),
  balance_paisa: z.number(),
  total: z.number(),
  rows: z.array(dueRowSchema),
});
export type Book = z.infer<typeof bookSchema>;
