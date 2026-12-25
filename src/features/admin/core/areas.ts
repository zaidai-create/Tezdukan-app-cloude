import "server-only";
import { cache } from "react";
import { z } from "zod";
import type { Option } from "./fields";
import { read } from "./rpc";

const areaSchema = z.object({
  id: z.uuid(),
  parent_id: z.uuid().nullable(),
  kind: z.enum(["city", "zone"]),
  name: z.string(),
  name_ur: z.string().nullable(),
  city: z.string().nullable(),
  center_lat: z.number().nullable(),
  center_lng: z.number().nullable(),
  radius_m: z.number().nullable(),
  is_active: z.boolean(),
  sort_order: z.number(),
  delivery_fee_paisa: z.number().nullable(),
  free_delivery_above_paisa: z.number().nullable(),
  min_order_paisa: z.number().nullable(),
  eta_minutes: z.number().nullable(),
  delivery_paused: z.boolean(),
  pause_reason: z.string().nullable(),
  dukans: z.number(),
  live: z.number(),
});
export type AdminArea = z.infer<typeof areaSchema>;

/** Cities and the areas inside them, once per request. */
export const getAreas = cache(() => read("admin_areas", {}, z.array(areaSchema)));

/** Areas to choose from in a form, with their city as the second line. */
export async function areaOptions({ cities = false } = {}): Promise<Option[]> {
  const areas = await getAreas();
  const names = new Map(areas.map((area) => [area.id, area.name]));
  return areas
    .filter((area) => cities || area.kind === "zone")
    .map((area) => ({
      value: area.id,
      label: area.name,
      hint: area.parent_id ? names.get(area.parent_id) : undefined,
    }));
}
