import { z } from "zod";

export const badgesSchema = z.object({
  approvals: z.number().int(),
  orders: z.number().int(),
  support: z.number().int(),
  customers: z.number().int(),
});
export type Badges = z.infer<typeof badgesSchema>;

export const foundKinds = [
  "shop",
  "org",
  "person",
  "customer_order",
  "order",
  "product",
  "brand",
  "area",
] as const;

export const foundSchema = z.array(
  z.object({
    kind: z.enum(foundKinds),
    id: z.uuid(),
    title: z.string(),
    subtitle: z.string().nullable(),
    status: z.string().nullable(),
  }),
);
export type FoundItem = z.infer<typeof foundSchema>[number];
