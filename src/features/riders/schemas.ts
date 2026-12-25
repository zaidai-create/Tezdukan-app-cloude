import { z } from "zod";

const spotSchema = { lat: z.number().nullable(), lng: z.number().nullable() };

export const vehicleKinds = ["bike", "cycle", "car", "foot"] as const;

/** An order in a rider's hands. The buyer's door is there once the rider has said yes. */
export const riderJobSchema = z.object({
  id: z.uuid(),
  status: z.enum(["given", "going", "picked"]),
  given_at: z.string().nullable(),
  /** A person chose this rider, so it does not wander off to the next one. */
  by_team: z.boolean(),
  number: z.string(),
  items: z.number(),
  packed: z.boolean(),
  /** To take at the door; 0 when it is paid already. */
  cash_paisa: z.number(),
  pay_paisa: z.number(),
  away_m: z.number().nullable(),
  trip_m: z.number().nullable(),
  problem: z.string().nullable(),
  shop: z.object({
    name: z.string(),
    phone: z.string().nullable(),
    text: z.string().nullable(),
    area: z.string().nullable(),
    area_ur: z.string().nullable(),
    ...spotSchema,
  }),
  to: z
    .object({
      name: z.string().nullable(),
      phone: z.string().nullable(),
      text: z.string().nullable(),
      notes: z.string().nullable(),
      ...spotSchema,
    })
    .nullable(),
});
export type RiderJob = z.infer<typeof riderJobSchema>;

export const riderEntryKinds = ["handed", "paid", "cash_fix", "pay_fix"] as const;

export const riderHomeSchema = z.object({
  name: z.string(),
  is_active: z.boolean(),
  on_duty: z.boolean(),
  duty_since: z.string().nullable(),
  cash_paisa: z.number(),
  pay_paisa: z.number(),
  cash_limit_paisa: z.number(),
  accept_minutes: z.number(),
  jobs: z.array(riderJobSchema),
  today: z.object({ done: z.number(), pay_paisa: z.number(), cash_paisa: z.number() }),
  done: z.array(
    z.object({
      id: z.uuid(),
      number: z.string(),
      shop: z.string(),
      at: z.string(),
      pay_paisa: z.number().nullable(),
      cash_paisa: z.number().nullable(),
    }),
  ),
  entries: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(riderEntryKinds),
      amount_paisa: z.number(),
      note: z.string().nullable(),
      at: z.string(),
    }),
  ),
});
export type RiderHome = z.infer<typeof riderHomeSchema>;

export const riderSteps = ["accept", "refuse", "pick", "deliver", "problem"] as const;
export type RiderStep = (typeof riderSteps)[number];

/** Why a rider gives an order back, or cannot finish it. Kept as a word everybody can read. */
export const backReasons = ["bike", "far", "sick"] as const;
export const problemReasons = [
  "shop_closed",
  "not_ready",
  "no_answer",
  "wrong_address",
  "no_money",
  "accident",
] as const;
export const riderReasons = [...backReasons, ...problemReasons] as const;
export type RiderReason = (typeof riderReasons)[number];
export const riderReasonOf = (word: string | null | undefined): RiderReason | null =>
  riderReasons.find((reason) => reason === word) ?? null;

/** What the dukan and the customer may know about the rider of one order. */
export const orderRiderSchema = z.object({
  on: z.boolean().nullable(),
  can_ask: z.boolean().nullable(),
  can_unask: z.boolean().nullable(),
  status: z.enum(["wanted", "given", "going", "picked", "delivered", "cancelled"]).nullable(),
  asked_at: z.string().nullable(),
  problem: z.string().nullable(),
  rider: z
    .object({
      /** For the team alone. */
      id: z.uuid().nullable(),
      name: z.string(),
      vehicle: z.enum(vehicleKinds),
      plate: z.string().nullable(),
      phone: z.string().nullable(),
    })
    .nullable(),
  spot: z.object({ lat: z.number(), lng: z.number(), at: z.string().nullable() }).nullable(),
  shop: z.object(spotSchema).nullable(),
  door: z.object(spotSchema).nullable(),
});
export type OrderRider = z.infer<typeof orderRiderSchema>;

const riderErrors = [
  "generic",
  "riders_off",
  "rider_has_it",
  "rider_busy",
  "not_a_rider",
  "job_gone",
  "invalid_transition",
  "order_not_found",
] as const;
export type RiderError = (typeof riderErrors)[number];
export const riderErrorKey = (message: string | undefined): RiderError =>
  riderErrors.find((key) => key === message) ?? "generic";

export type RiderResult<T> = { ok: true; data: T } | { ok: false; error: RiderError };
