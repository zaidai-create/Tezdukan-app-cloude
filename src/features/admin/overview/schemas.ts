import { z } from "zod";

const n = z.number();

export const overviewRanges = ["today", "week", "month"] as const;
export type OverviewRange = (typeof overviewRanges)[number];

const kpisSchema = z.object({
  customer_paisa: n,
  b2b_paisa: n,
  customer_orders: n,
  b2b_orders: n,
  customers: n,
  ordering_shops: n,
  new_users: n,
  new_shops: n,
  new_orgs: n,
});

export const overviewSchema = z.object({
  kpis: kpisSchema,
  previous: kpisSchema,
  totals: z.object({ shops: n, shops_live: n, orgs: n, users: n }),
  attention: z.object({
    pending_shops: n,
    pending_orgs: n,
    stuck_customer_orders: n,
    stuck_b2b_orders: n,
    open_support: n,
    deletion_requests: n,
  }),
  series: z.array(z.object({ day: z.string(), customer_paisa: n, b2b_paisa: n })),
  feed: z.array(
    z.object({
      kind: z.enum(["customer", "b2b"]),
      id: z.uuid(),
      number: z.string(),
      status: z.string(),
      total_paisa: n,
      created_at: z.string(),
      seller: z.string(),
      buyer: z.string().nullable(),
    }),
  ),
  top_shops: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      area: z.string().nullable(),
      orders: n,
      sales_paisa: n,
    }),
  ),
});
export type Overview = z.infer<typeof overviewSchema>;
