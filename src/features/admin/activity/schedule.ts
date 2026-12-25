import "server-only";
import { cache } from "react";
import { z } from "zod";
import { previewSchema } from "../core/describe";
import { read } from "../core/rpc";

const plannedSchema = z.array(
  z.object({
    id: z.uuid(),
    kind: z.string(),
    target: z.record(z.string(), z.unknown()),
    patch: z.record(z.string(), z.unknown()),
    preview: previewSchema.nullable(),
    run_at: z.string(),
    status: z.enum(["waiting", "done", "failed", "cancelled"]),
    ran_at: z.string().nullable(),
    error: z.string().nullable(),
    by_name: z.string().nullable(),
    can_cancel: z.boolean(),
  }),
);
export type Planned = z.infer<typeof plannedSchema>[number];

/** Changes set to happen by themselves, the next one first, then what became of older ones. */
export const getPlanned = cache(() => read("admin_schedule_list", {}, plannedSchema));
