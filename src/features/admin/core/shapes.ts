import { z } from "zod";

/** Shapes that several of the admin reads share. */

export const daySchema = z.object({
  day: z.string(),
  orders: z.number(),
  sales_paisa: z.number(),
});
export type SalesDay = z.infer<typeof daySchema>;

export const memberSchema = z.object({
  user_id: z.uuid().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.string(),
  status: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export const documentsSchema = z.object({
  cnic_number: z.string(),
  cnic_front_path: z.string(),
  cnic_back_path: z.string(),
  place_photo_path: z.string(),
});
