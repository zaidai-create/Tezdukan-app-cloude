import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";
import { desks } from "../desks";

const memberSchema = z.object({
  id: z.uuid(),
  full_name: z.string().nullable(),
  phone: z.string().nullable(),
  last_seen_at: z.string().nullable(),
  created_at: z.string(),
  is_owner: z.boolean(),
  /** An owner has all of them. */
  desks: z.array(z.enum(desks)),
  granted_by: z.string().nullable(),
  is_me: z.boolean(),
  /** Changes this person made in the panel in the last 30 days. */
  changes_30d: z.number(),
});
export type TeamMember = z.infer<typeof memberSchema>;

/** Everyone who may use the control panel, owners first. Only owners may ask. */
export const getTeam = () => read("admin_team", {}, z.array(memberSchema));
