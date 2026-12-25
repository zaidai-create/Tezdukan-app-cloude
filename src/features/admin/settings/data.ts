import "server-only";
import { cache } from "react";
import { z } from "zod";
import { read } from "../core/rpc";

const settingSchema = z.object({
  value: z.record(z.string(), z.unknown()),
  can_edit: z.boolean(),
  updated_at: z.string().nullable(),
});
export type SettingRow = z.infer<typeof settingSchema>;

/** Every group of settings this person's desks may see. */
export const getSettings = cache(() =>
  read("admin_settings", {}, z.record(z.string(), settingSchema)),
);

const flagsSchema = z.array(z.object({ key: z.string(), enabled: z.boolean() }));

export const getFlags = cache(async (): Promise<Record<string, boolean>> => {
  const flags = await read("admin_flags", {}, flagsSchema);
  return Object.fromEntries(flags.map((flag) => [flag.key, flag.enabled]));
});
