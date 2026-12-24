import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";

export const peopleViews = [
  "all",
  "customers",
  "dukandars",
  "distributors",
  "team",
  "blocked",
  "leaving",
] as const;
export type PeopleView = (typeof peopleViews)[number];
export const PEOPLE_PER_PAGE = 40;

const personRowSchema = z.object({
  id: z.uuid(),
  full_name: z.string().nullable(),
  phone: z.string().nullable(),
  avatar_path: z.string().nullable(),
  created_at: z.string(),
  last_seen_at: z.string().nullable(),
  orders: z.number(),
  spent_paisa: z.number(),
  last_order_at: z.string().nullable(),
  in_dukan: z.boolean(),
  in_org: z.boolean(),
  on_team: z.boolean(),
  blocked: z.boolean(),
  leaving: z.boolean(),
});
export type PersonRow = z.infer<typeof personRowSchema>;

export const getPeople = (
  { query, view }: { query?: string; view: PeopleView },
  page = 1,
  size = PEOPLE_PER_PAGE,
) =>
  read(
    "admin_people",
    { p_query: query, p_view: view, p_limit: size, p_offset: (page - 1) * size },
    z.object({
      counts: z.record(z.enum(peopleViews), z.number()),
      total: z.number(),
      rows: z.array(personRowSchema),
    }),
  );

const placeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.string(),
  status: z.string(),
});

const personSchema = z.object({
  id: z.uuid(),
  full_name: z.string().nullable(),
  phone: z.string().nullable(),
  avatar_path: z.string().nullable(),
  locale: z.string(),
  created_at: z.string(),
  last_seen_at: z.string().nullable(),
  has_push: z.boolean(),
  block: z
    .object({ reason: z.string().nullable(), at: z.string(), by: z.string().nullable() })
    .nullable(),
  blocked_before: z.number(),
  team: z.object({ role: z.enum(["owner", "staff"]), desks: z.array(z.string()) }).nullable(),
  shops: z.array(placeSchema),
  orgs: z.array(placeSchema),
  addresses: z.array(
    z.object({
      id: z.uuid(),
      label: z.string().nullable(),
      line1: z.string().nullable(),
      line2: z.string().nullable(),
      landmark: z.string().nullable(),
      lat: z.number().nullable(),
      lng: z.number().nullable(),
      is_default: z.boolean(),
    }),
  ),
  stats: z.object({
    orders: z.number(),
    delivered: z.number(),
    cancelled: z.number(),
    spent_paisa: z.number(),
    first_order_at: z.string().nullable(),
    last_order_at: z.string().nullable(),
  }),
  deletion: z
    .object({
      id: z.uuid(),
      status: z.string(),
      reason: z.string().nullable(),
      at: z.string(),
    })
    .nullable(),
  support_id: z.uuid().nullable(),
});
export type AdminPerson = z.infer<typeof personSchema>;

export const getPerson = (id: string) =>
  read("admin_person", { p_id: id }, personSchema.nullable());

export const deletionSchema = z.object({
  id: z.uuid(),
  /** Still there after `completed`: the account itself was not removed yet. */
  user_id: z.uuid().nullable(),
  phone: z.string().nullable(),
  full_name: z.string().nullable(),
  reason: z.string().nullable(),
  status: z.enum(["requested", "in_review", "completed", "rejected"]),
  created_at: z.string(),
  handled_at: z.string().nullable(),
  handled_by: z.string().nullable(),
  notes: z.string().nullable(),
  open_orders: z.number(),
  owns: z.array(z.string()),
  on_team: z.boolean(),
});
export type Deletion = z.infer<typeof deletionSchema>;

export const getDeletions = () => read("admin_deletions", {}, z.array(deletionSchema));
