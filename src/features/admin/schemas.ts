import { z } from "zod";

const text = z.string().nullable();

export const flagSchema = z.object({
  key: z.string(),
  description: text,
  enabled: z.boolean(),
  updated_at: z.string(),
});
export type Flag = z.infer<typeof flagSchema>;

export const auditEntrySchema = z.object({
  id: z.uuid(),
  action: z.string(),
  entity_type: z.string(),
  entity_id: z.uuid().nullable(),
  created_at: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  actor_name: text,
  actor_phone: text,
  shop_name: text,
  org_name: text,
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
