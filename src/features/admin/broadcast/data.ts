import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";
import { customerGroups } from "../crm/schemas";
import { audiences } from "./schemas";

const broadcastSchema = z.object({
  id: z.string(),
  audience: z.enum(audiences),
  title: z.string(),
  body: z.string(),
  link: z.string().nullable(),
  sent_count: z.number(),
  push_count: z.number(),
  created_at: z.string(),
  to_name: z.string().nullable(),
  by_name: z.string().nullable(),
  opened: z.number(),
  /** Sent from the CRM: to one group of customers, or to everyone with a tag. */
  grp: z.enum(customerGroups).nullable(),
  tag: z.string().nullable(),
  /** The coupon that went with it, and how many orders used it. */
  code: z.string().nullable(),
  coupon_orders: z.number(),
});
export type Broadcast = z.infer<typeof broadcastSchema>;

/** The last fifty, newest first, with how many people have opened each. */
export const getBroadcasts = () => read("admin_broadcasts", {}, z.array(broadcastSchema));
