import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";
import { clockSchema, clockSteps } from "../live/schemas";
import type { OrderKind } from "../ui/tags";

export const orderKinds = ["all", "customer", "b2b"] as const;
export type OrderKindFilter = (typeof orderKinds)[number];
export const orderViews = ["all", "waiting", "late", "moving", "done", "cancelled"] as const;
export type OrderView = (typeof orderViews)[number];
export const ORDERS_PER_PAGE = 40;

const orderRowSchema = z.object({
  kind: z.enum(["customer", "b2b"]),
  id: z.uuid(),
  number: z.string(),
  status: z.string(),
  total_paisa: z.number(),
  items_count: z.number(),
  created_at: z.string(),
  seller: z.string().nullable(),
  buyer: z.string().nullable(),
  phone: z.string().nullable(),
  /** late: nobody has answered it for too long. */
  stage: z.enum(["waiting", "late", "moving", "done", "cancelled"]),
});
export type OrderRow = z.infer<typeof orderRowSchema>;

export type OrderFilter = {
  kind?: OrderKindFilter;
  view?: OrderView;
  query?: string;
  shop?: string | null;
  org?: string | null;
  person?: string | null;
};

export const getOrders = (filter: OrderFilter, page = 1, size = ORDERS_PER_PAGE) =>
  read(
    "admin_order_list",
    {
      p_kind: filter.kind ?? "all",
      p_view: filter.view ?? "all",
      p_query: filter.query,
      p_shop_id: filter.shop,
      p_org_id: filter.org,
      p_person_id: filter.person,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      counts: z.record(z.enum(orderViews), z.number()),
      total: z.number(),
      rows: z.array(orderRowSchema),
    }),
  );

const sideSchema = z.object({
  kind: z.enum(["shop", "org", "person"]),
  id: z.uuid().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
});

const orderSchema = z.object({
  kind: z.enum(["customer", "b2b"]),
  id: z.uuid(),
  number: z.string(),
  status: z.string(),
  stage: orderRowSchema.shape.stage,
  created_at: z.string(),
  /** The step it waits in and until when; none for a finished order or a stock order. */
  clock: clockSchema.nullish(),
  alerts: z
    .array(
      z.object({
        step: z.enum(clockSteps),
        reminders: z.number(),
        reminded_at: z.string().nullable(),
        late_at: z.string().nullable(),
      }),
    )
    .default([]),
  notes: z.string().nullable(),
  if_unavailable: z.string().nullable(),
  reason: z.string().nullable(),
  /** "buyer", or the name of who did it. */
  cancelled_by: z.string().nullable(),
  seller: sideSchema.extend({
    image_path: z.string().nullable(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
  }),
  buyer: sideSchema.extend({ orders: z.number(), cancelled: z.number() }),
  address: z
    .object({
      label: z.string().nullish(),
      /** A customer's order keeps the whole address in one line, a stock order in parts. */
      text: z.string().nullish(),
      line1: z.string().nullish(),
      line2: z.string().nullish(),
      landmark: z.string().nullish(),
      city: z.string().nullish(),
      lat: z.coerce.number().nullish(),
      lng: z.coerce.number().nullish(),
    })
    .loose()
    .nullable()
    .catch(null),
  payment: z.object({ method: z.string(), status: z.string() }),
  bill: z.object({
    subtotal: z.number(),
    discount: z.number(),
    delivery_fee: z.number(),
    total: z.number(),
  }),
  items: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      name_ur: z.string().nullable(),
      image_path: z.string().nullable(),
      qty: z.number(),
      unit: z.string().nullable(),
      unit_price_paisa: z.number(),
      line_total_paisa: z.number(),
    }),
  ),
  changes: z.array(
    z.object({
      kind: z.enum(["removed", "replaced"]),
      item: z.string(),
      new_item: z.string().nullable(),
      amount_paisa: z.number().nullable(),
      at: z.string(),
    }),
  ),
  timeline: z.array(
    z.object({
      status: z.string(),
      at: z.string(),
      by: z.string().nullish(),
      note: z.string().nullish(),
    }),
  ),
  review: z.object({ rating: z.number(), comment: z.string().nullable() }).nullable(),
});
export type AdminOrder = z.infer<typeof orderSchema>;

export const getOrder = (kind: OrderKind, id: string) =>
  read("admin_order", { p_kind: kind, p_id: id }, orderSchema.nullable());
