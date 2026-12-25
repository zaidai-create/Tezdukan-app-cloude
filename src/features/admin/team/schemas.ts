import { z } from "zod";
import { desks } from "../desks";

/** What a person is in the panel. `none` takes them off the team. */
export const teamRoles = ["staff", "owner", "none"] as const;
export type TeamRole = (typeof teamRoles)[number];

export const seatSchema = z.object({
  phone: z.string().min(10).max(20),
  role: z.enum(teamRoles),
  desks: z.array(z.enum(desks)).max(desks.length),
});
export type Seat = z.infer<typeof seatSchema>;
