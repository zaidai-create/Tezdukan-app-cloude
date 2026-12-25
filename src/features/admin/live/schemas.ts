import { z } from "zod";

/** The steps of a customer's order that somebody still has to finish, in their order. */
export const liveStatuses = ["placed", "accepted", "packed", "out_for_delivery"] as const;
export type LiveStatus = (typeof liveStatuses)[number];

/** What is being waited for: a yes, the packing, or the way to the door. */
export const clockSteps = ["accept", "pack", "road"] as const;
export type ClockStep = (typeof clockSteps)[number];

export const clockSchema = z.object({
  step: z.enum(clockSteps),
  since: z.string(),
  due: z.string(),
});
export type OrderClock = z.infer<typeof clockSchema>;

const placeSchema = { lat: z.number().nullable(), lng: z.number().nullable() };

export const liveOrderSchema = clockSchema.extend({
  id: z.uuid(),
  number: z.string(),
  status: z.enum(liveStatuses),
  created_at: z.string(),
  total_paisa: z.number(),
  items: z.number(),
  has_note: z.boolean(),
  reminders: z.number(),
  reminded_at: z.string().nullable(),
  is_first: z.boolean(),
  shop: z.object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
    photo_path: z.string().nullable(),
    area: z.string().nullable(),
    area_ur: z.string().nullable(),
    ...placeSchema,
  }),
  buyer: z.object({
    id: z.uuid().nullable(),
    name: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  to: z.object({ text: z.string().nullable(), ...placeSchema }),
  /** Only when one of TezDukan's own riders was asked for. */
  rider: z
    .object({
      status: z.enum(["wanted", "given", "going", "picked"]),
      id: z.uuid().nullable(),
      name: z.string().nullable(),
      phone: z.string().nullable(),
      problem: z.string().nullable(),
    })
    .nullable(),
});
export type LiveOrder = z.infer<typeof liveOrderSchema>;

const minutes = z.number().nullable();

export const liveSchema = z.object({
  counts: z.record(z.enum([...liveStatuses, "late"]), z.number()),
  today: z.object({
    orders: z.number(),
    delivered: z.number(),
    cancelled: z.number(),
    missed: z.number(),
    sales_paisa: z.number(),
    /** The middle one of today, in minutes. */
    answer_minutes: minutes,
    door_minutes: minutes,
  }),
  speed: z.object({
    accept_minutes: z.number(),
    pack_minutes: z.number(),
    road_minutes: z.number(),
    cancel_minutes: minutes,
    pause_after: z.number().nullable(),
  }),
  stock_waiting: z.number(),
  rows: z.array(liveOrderSchema),
  closed: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      phone: z.string().nullable(),
      whatsapp: z.string().nullable(),
      orders: z.number(),
      at: z.string(),
    }),
  ),
});
export type Live = z.infer<typeof liveSchema>;
