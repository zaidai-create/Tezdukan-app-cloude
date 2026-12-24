import "server-only";
import { z } from "zod";
import { daySchema } from "../core/shapes";
import { read } from "../core/rpc";

const totalsSchema = z.object({
  orders: z.number(),
  delivered: z.number(),
  cancelled: z.number(),
  sales_paisa: z.number(),
  average_paisa: z.number(),
  discount_paisa: z.number(),
  /** null: nothing was delivered. */
  delivery_minutes: z.number().nullable(),
  customers: z.number(),
  new_customers: z.number(),
  b2b_orders: z.number(),
  b2b_sales_paisa: z.number(),
});
export type ReportTotals = z.infer<typeof totalsSchema>;

/** null: a dukan without an area, a product that is in no category any more. */
const named = { name: z.string().nullable(), name_ur: z.string().nullable() };

const reportSchema = z.object({
  from: z.string(),
  to: z.string(),
  totals: totalsSchema,
  /** The same number of days, just before. */
  previous: totalsSchema,
  days: z.array(daySchema.extend({ b2b_paisa: z.number() })),
  /** Orders in each hour of the day, 0 to 23, Pakistani time. */
  hours: z.array(z.number()),
  dukans: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      area: z.string().nullable(),
      orders: z.number(),
      delivered: z.number(),
      cancelled: z.number(),
      sales_paisa: z.number(),
    }),
  ),
  areas: z.array(z.object({ ...named, orders: z.number(), sales_paisa: z.number() })),
  categories: z.array(
    z.object({ id: z.uuid().nullable(), ...named, qty: z.number(), sales_paisa: z.number() }),
  ),
  products: z.array(
    z.object({
      name: z.string(),
      name_ur: z.string().nullable(),
      image_path: z.string().nullable(),
      qty: z.number(),
      sales_paisa: z.number(),
      dukans: z.number(),
    }),
  ),
  reasons: z.array(z.object({ reason: z.string().nullable(), orders: z.number() })),
});
export type Report = z.infer<typeof reportSchema>;

/** Everything one stretch of days has to say, for all of TezDukan or for one area. */
export const getReport = ({ from, to, area }: { from: string; to: string; area: string | null }) =>
  read("admin_report", { p_from: from, p_to: to, p_area: area }, reportSchema);

/** The lists of a report. Each is a view on the page and a file for Excel. */
export const reportLists = ["dukans", "areas", "categories", "best", "days"] as const;
export type ReportList = (typeof reportLists)[number];
