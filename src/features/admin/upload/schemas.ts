import { z } from "zod";
import { PART, uploadKinds } from "./columns";

/** What the database says about one row (migration 20261224130000_uploads.sql). */
export const rowStates = ["new", "change", "same", "bad"] as const;
export type RowState = (typeof rowStates)[number];

export const answerSchema = z.object({
  n: z.number(),
  state: z.enum(rowStates),
  name: z.string().nullish(),
  before: z.record(z.string(), z.unknown()).nullish(),
  after: z.record(z.string(), z.unknown()).nullish(),
  /** A brand that was not there and is made with this row. */
  made: z.string().nullish(),
  error: z.string().nullish(),
  detail: z.string().nullish(),
});
export type Answer = z.infer<typeof answerSchema>;

const rowSchema = z.object({
  n: z.int().min(1).max(1_000_000),
  patch: z.record(
    z.string().max(40),
    z.union([z.string().max(2000), z.number(), z.boolean(), z.array(z.string().max(80)).max(12)]),
  ),
  brand: z.string().max(160).optional(),
  category: z.string().max(160).optional(),
  area: z.string().max(160).optional(),
});

export const lookSchema = z.object({
  kind: z.enum(uploadKinds),
  rows: z.array(rowSchema).min(1).max(PART),
  addBrands: z.boolean(),
  assignedTo: z.uuid().nullable(),
});
export type Look = z.input<typeof lookSchema>;

export const saveSchema = lookSchema.extend({
  id: z.uuid(),
  file: z.string().trim().min(1).max(160),
  count: z.int().min(1).max(5000),
  /** Rows of the file that are not sent, because they are known to be wrong. */
  left: z.int().min(0).max(5000),
});
export type Save = z.input<typeof saveSchema>;

export const takenBackSchema = z.object({
  undone: z.number(),
  more: z.boolean(),
  kept: z.number(),
});
export type TakenBack = z.infer<typeof takenBackSchema>;

export const pastSchema = z.array(
  z.object({
    id: z.uuid(),
    file: z.string(),
    rows: z.number(),
    added: z.number(),
    changed: z.number(),
    left_out: z.number(),
    undone: z.number(),
    undone_at: z.string().nullable(),
    at: z.string(),
    by: z.string().nullable(),
  }),
);
export type PastUpload = z.infer<typeof pastSchema>[number];
