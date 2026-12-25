import { z } from "zod";

/**
 * What the CRM knows (migration 20261224030000_crm.sql). A lead is a dukan or a distributor on its
 * way to TezDukan; a follow-up is one thing to do for a lead, a person, a dukan or a company.
 */
export const leadStages = [
  "new",
  "contacted",
  "visited",
  "agreed",
  "registered",
  "live",
  "lost",
] as const;
export type LeadStage = (typeof leadStages)[number];
export type StageHere = Exclude<LeadStage, "registered" | "live">;

/** The other two happen by themselves: when they sign up in the app, and when they are approved. */
export const handStages = ["new", "contacted", "visited", "agreed", "lost"] as const;
export const isHandStage = (stage: LeadStage): stage is StageHere =>
  (handStages as readonly string[]).includes(stage);

export const leadKinds = ["dukan", "distributor"] as const;
export const leadSources = [
  "field_visit",
  "referral",
  "whatsapp",
  "facebook",
  "call",
  "app",
  "booker",
  "other",
] as const;
export const lostReasons = [
  "not_interested",
  "price",
  "no_smartphone",
  "other_app",
  "closed",
  "no_answer",
  "other",
] as const;
export type LostReason = (typeof lostReasons)[number];

export const touchKinds = ["call", "whatsapp", "visit", "note"] as const;
export type TouchKind = (typeof touchKinds)[number];
export const outcomes = [
  "reached",
  "interested",
  "call_back",
  "no_answer",
  "not_interested",
] as const;
export type Outcome = (typeof outcomes)[number];
export const taskKinds = ["call", "whatsapp", "visit", "other"] as const;
export type TaskKind = (typeof taskKinds)[number];

export const subjectKinds = ["lead", "person", "shop", "org"] as const;
export type SubjectKind = (typeof subjectKinds)[number];
/** Who a note or a follow-up is about. */
export type Subject = { kind: SubjectKind; id: string; name: string };

export const customerGroups = [
  "best",
  "regular",
  "new",
  "sometimes",
  "quiet",
  "lost",
  "never",
] as const;
export type CustomerGroup = (typeof customerGroups)[number];

const who = z.object({ id: z.uuid(), name: z.string() });
export type Colleague = z.infer<typeof who> & { me: boolean };
export const colleaguesSchema = z.array(who.extend({ me: z.boolean() }));
export const knownTagsSchema = z.array(z.string());

const extras = z.record(z.string(), z.unknown()).nullable().catch(null);

export const taskSchema = z.object({
  id: z.uuid(),
  kind: z.enum(taskKinds),
  title: z.string(),
  /** Written by a rule of the panel, not by a person. */
  rule: z.string().nullable(),
  data: extras,
  due_at: z.string(),
  assigned: who.nullable(),
  done_at: z.string().nullable(),
  done_by: who.nullable(),
});
export type Task = z.infer<typeof taskSchema>;

export const leadSchema = z.object({
  id: z.uuid(),
  kind: z.enum(leadKinds),
  name: z.string(),
  contact_name: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  area_id: z.uuid().nullable(),
  area: z.string().nullable(),
  area_ur: z.string().nullable(),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  source: z.enum(leadSources),
  stage: z.enum(leadStages),
  stage_since: z.string(),
  lost_reason: z.enum(lostReasons).nullable(),
  expected_monthly_paisa: z.number().nullable(),
  assigned: who.nullable(),
  tags: z.array(z.string()),
  note: z.string().nullable(),
  shop_id: z.uuid().nullable(),
  org_id: z.uuid().nullable(),
  is_active: z.boolean(),
  created_at: z.string(),
  last_touch_at: z.string().nullable(),
  next: taskSchema.nullable(),
  orders_30d: z.number().nullable(),
});
export type Lead = z.infer<typeof leadSchema>;

export const leadsSchema = z.object({
  stages: z.array(
    z.object({ stage: z.enum(leadStages), count: z.number(), expected_paisa: z.number() }),
  ),
  total: z.number(),
  late: z.number(),
  rows: z.array(leadSchema),
  tags: z.array(z.string()),
});
export type Leads = z.infer<typeof leadsSchema>;

export const leadPageSchema = leadSchema
  .extend({
    made_by: who.nullable(),
    became: z
      .object({
        kind: z.enum(["shop", "org"]),
        id: z.uuid(),
        name: z.string(),
        status: z.string(),
        approved_at: z.string().nullable(),
      })
      .nullable(),
    matches: z.array(
      z.object({
        kind: z.enum(["lead", "shop", "org"]),
        id: z.uuid(),
        name: z.string(),
        state: z.string(),
        taken: z.boolean(),
      }),
    ),
  })
  .nullable();
export type LeadPageData = NonNullable<z.infer<typeof leadPageSchema>>;

export const noteSchema = z.object({
  id: z.uuid(),
  kind: z.enum([...touchKinds, "system", "done"]),
  outcome: z.enum(outcomes).nullable(),
  body: z.string().nullable(),
  event: z.string().nullable(),
  data: extras,
  at: z.string(),
  by: who.nullable(),
  mine: z.boolean(),
});
export type NoteLine = z.infer<typeof noteSchema>;

export const limitKinds = ["normal", "trusted", "own"] as const;
export const aboutSchema = z.object({
  tags: z.array(z.string()),
  keeper: who.nullable(),
  limits: z.enum(limitKinds),
  order_paisa: z.number().nullable(),
  open_orders: z.number().nullable(),
  lead_id: z.uuid().nullable(),
  tasks: z.array(taskSchema),
  notes: z.array(noteSchema),
});
export type About = z.infer<typeof aboutSchema>;

export const followupViews = ["now", "coming", "done"] as const;
export type FollowupView = (typeof followupViews)[number];
const aboutWho = z.object({
  kind: z.enum(subjectKinds),
  id: z.uuid(),
  name: z.string(),
  contact: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  area: z.string().nullable(),
  area_ur: z.string().nullable(),
  state: z.string().nullable(),
});
export const followupsSchema = z.object({
  counts: z.object({
    late: z.number(),
    today: z.number(),
    coming: z.number(),
    done: z.number(),
  }),
  total: z.number(),
  rows: z.array(taskSchema.extend({ about: aboutWho.nullable() })),
});
export type Followups = z.infer<typeof followupsSchema>;
export type Followup = Followups["rows"][number];

export const groupLimitsSchema = z.object({
  new_days: z.number(),
  regular_orders: z.number(),
  vip_orders: z.number(),
  vip_spend_paisa: z.number(),
  quiet_days: z.number(),
  lost_days: z.number(),
});
export type GroupLimits = z.infer<typeof groupLimitsSchema>;

export const groupsSchema = z.object({
  limits: groupLimitsSchema,
  total: z.number(),
  groups: z.array(
    z.object({
      group: z.enum(customerGroups),
      people: z.number(),
      spent_paisa: z.number(),
      orders: z.number(),
      with_push: z.number(),
    }),
  ),
  tags: z.array(z.object({ tag: z.string(), people: z.number() })),
});
export type Groups = z.infer<typeof groupsSchema>;

export const groupPeopleSchema = z.object({
  total: z.number(),
  rows: z.array(
    z.object({
      id: z.uuid(),
      name: z.string().nullable(),
      phone: z.string().nullable(),
      group: z.enum(customerGroups),
      joined_at: z.string(),
      orders: z.number(),
      spent_paisa: z.number(),
      first_at: z.string().nullable(),
      last_at: z.string().nullable(),
      shop: z.object({ id: z.uuid(), name: z.string() }).nullable(),
      tags: z.array(z.string()),
      with_push: z.boolean(),
      blocked: z.boolean(),
    }),
  ),
});
export type GroupPeople = z.infer<typeof groupPeopleSchema>;
export const groupSorts = ["spent", "last", "orders", "joined"] as const;

const count = z.number();
export const resultsSchema = z.object({
  from: z.string(),
  to: z.string(),
  made: count,
  live: count,
  lost: count,
  open: count,
  expected_paisa: count,
  calls: count,
  visits: count,
  days_to_live: z.number().nullable(),
  funnel: z.array(z.object({ stage: z.enum(leadStages), count })),
  reasons: z.array(z.object({ reason: z.enum(lostReasons).nullable(), count })),
  sources: z.array(z.object({ source: z.enum(leadSources), made: count, live: count })),
  areas: z.array(
    z.object({ area: z.string(), area_ur: z.string().nullable(), made: count, live: count }),
  ),
  team: z.array(who.extend({ calls: count, visits: count, open: count, live: count, late: count })),
  days: z.array(z.object({ day: z.string(), made: count, live: count })),
});
export type Results = z.infer<typeof resultsSchema>;

/** One thing someone did, what came of it, and what happens next. */
export const touchSchema = z.object({
  subject: z.enum(subjectKinds),
  id: z.uuid(),
  kind: z.enum(touchKinds),
  outcome: z.enum(outcomes).nullable(),
  body: z.string().trim().max(2000),
  /** Follow-ups this one has dealt with. */
  done: z.array(z.uuid()).max(30),
  next: z
    .object({
      kind: z.enum(taskKinds),
      title: z.string().trim().min(2).max(200),
      due_at: z.iso.datetime({ offset: true }),
      assigned_to: z.uuid().nullable(),
    })
    .nullable(),
  /** Only for a lead that moves. */
  stage: z.enum(handStages).nullable(),
  lost_reason: z.enum(lostReasons).nullable(),
});
export type Touch = z.input<typeof touchSchema>;

export const giftSchema = z.object({
  person: z.uuid(),
  amount_paisa: z.number().int().min(1000).max(10_000_000),
  days: z.number().int().min(1).max(180),
  note: z.string().trim().min(3).max(300),
  order: z.uuid().nullable(),
});
export type Gift = z.input<typeof giftSchema>;

export const GROUP_BODY_MAX = 280;
export const groupMessageSchema = z.object({
  group: z.enum(customerGroups).nullable(),
  tag: z.string().trim().min(1).max(24).nullable(),
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(GROUP_BODY_MAX),
  link: z
    .string()
    .regex(/^\/[A-Za-z0-9/_?=&.-]*$/)
    .nullable(),
  coupon: z
    .object({
      amount_paisa: z.number().int().min(1000).max(10_000_000),
      days: z.number().int().min(1).max(180),
      min_order_paisa: z.number().int().min(0).max(100_000_000),
    })
    .nullable(),
});
export type GroupMessage = z.input<typeof groupMessageSchema>;
