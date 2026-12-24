import { z } from "zod";

export const GAPS_AT_ONCE = 60;
/** The database takes this many products in one go. */
export const MOST_AT_ONCE = 200;

const gapSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  name_ur: z.string().nullable(),
  pack_size_label: z.string().nullable(),
  image_path: z.string().nullable(),
  mrp_paisa: z.number().nullable(),
  brand: z.string().nullable(),
  category: z.string().nullable(),
});
export type Gap = z.infer<typeof gapSchema>;

export const gapsSchema = z.object({ total: z.number(), rows: z.array(gapSchema) });
export type Gaps = z.infer<typeof gapsSchema>;
