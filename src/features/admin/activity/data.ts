import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";

const values = z.record(z.string(), z.unknown()).nullable();

export const activitySchema = z.array(
  z.object({
    id: z.uuid(),
    action: z.string(),
    entity_type: z.string().nullable(),
    entity_id: z.string().nullable(),
    created_at: z.string(),
    before: values,
    after: values,
    desk: z.string().nullable(),
    name: z.string().nullable(),
    key: z.string().nullable(),
    locale: z.string().nullable(),
    by_assistant: z.boolean(),
    by_schedule: z.boolean(),
    is_undo: z.boolean(),
    actor_id: z.string().nullable(),
    actor_name: z.string().nullable(),
    shop_name: z.string().nullable(),
    org_name: z.string().nullable(),
    /** yes: can go back · undone: went back · changed: changed again since · no: cannot. */
    undo: z.enum(["yes", "no", "undone", "changed"]),
  }),
);
export type Activity = z.infer<typeof activitySchema>[number];

export const getActivity = (filter: {
  desk?: string | null;
  entityId?: string | null;
  actor?: string | null;
  before?: string | null;
  limit?: number;
}): Promise<Activity[]> =>
  read(
    "admin_activity",
    {
      p_desk: filter.desk,
      p_entity_id: filter.entityId,
      p_actor: filter.actor,
      p_before: filter.before,
      p_limit: filter.limit ?? 40,
    },
    activitySchema,
  );
