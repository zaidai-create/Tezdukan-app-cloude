import { z } from "zod";

export const vehicles = ["bike", "cycle", "car", "foot"] as const;
export type Vehicle = (typeof vehicles)[number];

/** Asked for, asked of a rider, on the way to the dukan, goods in the bag, done. */
export const jobStatuses = [
  "wanted",
  "given",
  "going",
  "picked",
  "delivered",
  "cancelled",
] as const;
export type JobStatus = (typeof jobStatuses)[number];

const place = { lat: z.number().nullable(), lng: z.number().nullable() };

export const riderSchema = z.object({
  id: z.uuid(),
  /** Null until somebody signs up with the number. */
  user_id: z.uuid().nullable(),
  name: z.string(),
  phone: z.string(),
  vehicle: z.enum(vehicles),
  plate: z.string().nullable(),
  area_id: z.uuid().nullable(),
  area: z.string().nullable(),
  /** Their own pay per delivery; the rule's when null. */
  pay_paisa: z.number().nullable(),
  note: z.string().nullable(),
  is_active: z.boolean(),
  on_duty: z.boolean(),
  duty_since: z.string().nullable(),
  seen_at: z.string().nullable(),
  jobs: z.number(),
  /** Customers' money in the rider's pocket. */
  cash_paisa: z.number(),
  /** Earned and not paid out yet. */
  owed_paisa: z.number(),
  month: z.object({ done: z.number(), minutes: z.number().nullable() }),
  refused: z.number(),
  ...place,
});
export type Rider = z.infer<typeof riderSchema>;

export const jobSchema = z.object({
  order_id: z.uuid(),
  number: z.string(),
  status: z.enum(jobStatuses),
  order_status: z.string(),
  total_paisa: z.number(),
  cod: z.boolean(),
  asked_at: z.string(),
  given_at: z.string().nullable(),
  going_at: z.string().nullable(),
  picked_at: z.string().nullable(),
  done_at: z.string().nullable(),
  problem: z.string().nullable(),
  refused: z.number(),
  pay_paisa: z.number().nullable(),
  cash_paisa: z.number().nullable(),
  rider: z.object({ id: z.uuid(), name: z.string(), phone: z.string() }).nullable(),
  shop: z.object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    area: z.string().nullable(),
    ...place,
  }),
  to: z.object({ name: z.string().nullable(), text: z.string().nullable(), ...place }),
});
export type Job = z.infer<typeof jobSchema>;

export const ridersSchema = z.object({
  on: z.boolean(),
  assign: z.enum(["team", "auto"]),
  cash_limit_paisa: z.number(),
  today: z.number(),
  jobs: z.array(jobSchema),
  riders: z.array(riderSchema),
});
export type Riders = z.infer<typeof ridersSchema>;

export const accountKinds = ["took", "handed", "cash_fix", "earned", "paid", "pay_fix"] as const;
export type AccountKind = (typeof accountKinds)[number];

/** What the team writes by hand; the rest comes from deliveries. */
export const moneyKinds = ["handed", "paid", "cash_fix", "pay_fix"] as const;
export type MoneyKind = (typeof moneyKinds)[number];
export const isMoneyKind = (kind: string): kind is MoneyKind =>
  (moneyKinds as readonly string[]).includes(kind);
/** The two accounts of a rider: customers' cash, and what TezDukan owes for the work. */
export const isCashKind = (kind: AccountKind) => ["took", "handed", "cash_fix"].includes(kind);

const entrySchema = z.object({
  id: z.uuid(),
  kind: z.enum(accountKinds),
  amount_paisa: z.number(),
  note: z.string().nullable(),
  on: z.string(),
  at: z.string(),
  number: z.string().nullable(),
  by: z.string().nullable(),
  voided: z.boolean(),
});
export type AccountEntry = z.infer<typeof entrySchema>;

export const oneRiderSchema = riderSchema.extend({
  list: z.array(jobSchema),
  entries: z.array(entrySchema),
});
export type OneRider = z.infer<typeof oneRiderSchema>;

export const freeRiderSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string(),
  on_duty: z.boolean(),
  jobs: z.number(),
  signed_up: z.boolean(),
  cash_paisa: z.number(),
  away_m: z.number().nullable(),
  refused: z.boolean(),
});
export type FreeRider = z.infer<typeof freeRiderSchema>;

export const moneySchema = z.object({
  rider: z.uuid(),
  kind: z.enum(moneyKinds),
  /** Minus only in a correction. */
  amount: z.number().int(),
  note: z.string().trim().max(300).nullable(),
});
export type RiderMoneyEntry = z.input<typeof moneySchema>;
