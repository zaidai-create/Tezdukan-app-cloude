import "server-only";
import { z } from "zod";
import { read } from "../core/rpc";
import { lockStateSchema } from "./state";

/** What the lock wants next from the person at this device. */
export const getLock = () => read("admin_lock", {}, lockStateSchema);

const deviceSchema = z.object({
  id: z.uuid(),
  agent: z.string().nullable(),
  ip: z.string().nullable(),
  first_at: z.string(),
  last_at: z.string(),
  state: z.enum(["open", "locked", "out", "waiting", "refused"]),
  here: z.boolean(),
});
export type PanelDevice = z.infer<typeof deviceSchema>;

const memberSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  owner: z.boolean(),
  me: z.boolean(),
  pin_set_at: z.string().nullable(),
  locked_until: z.string().nullable(),
  devices: z.array(deviceSchema),
});
export type PanelMember = z.infer<typeof memberSchema>;

/** Devices and PINs: one's own, and for owners the whole team's. */
export const getSecurity = () =>
  read(
    "admin_security",
    {},
    z.object({
      pin_set_at: z.string().nullable(),
      devices: z.array(deviceSchema),
      team: z.array(memberSchema).nullable(),
    }),
  );
