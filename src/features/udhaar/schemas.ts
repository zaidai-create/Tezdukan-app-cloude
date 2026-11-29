import { z } from "zod";

const paisa = z.coerce.number().int();

export const khataKinds = ["gave", "got"] as const;
export type KhataKind = (typeof khataKinds)[number];

export const khataBookSchema = z.object({
  to_get_paisa: paisa,
  to_give_paisa: paisa,
  customers: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      phone: z.string().nullable(),
      balance_paisa: paisa,
      last_entry_at: z.string().nullable(),
      entries: z.number().int(),
    }),
  ),
});
export type KhataBook = z.infer<typeof khataBookSchema>;
export type KhataCustomerRow = KhataBook["customers"][number];

export const khataCustomerSchema = z.object({
  customer: z.object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string().nullable(),
    balance_paisa: paisa,
  }),
  shop: z.object({ id: z.uuid(), name: z.string() }),
  entries: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(khataKinds),
      amount_paisa: paisa,
      note: z.string().nullable(),
      entry_date: z.string(),
      created_at: z.string(),
      deleted_at: z.string().nullable(),
      running_paisa: paisa,
    }),
  ),
});
export type KhataCustomer = z.infer<typeof khataCustomerSchema>;

export const addCustomerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(20).optional(),
});

export const addEntrySchema = z.object({
  customerId: z.uuid(),
  kind: z.enum(khataKinds),
  amountPaisa: z.number().int().positive().max(10_000_000_000),
  note: z.string().trim().max(200).optional(),
});
