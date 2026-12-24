import { z } from "zod";

export const audiences = ["customers", "dukandars", "distributors", "everyone", "one"] as const;
export type Audience = (typeof audiences)[number];
export type GroupAudience = Exclude<Audience, "one">;

export const TITLE_MAX = 80;
export const BODY_MAX = 300;

/** Limits match public.admin_broadcast. */
export const messageSchema = z
  .object({
    audience: z.enum(audiences),
    title: z.string().trim().min(1).max(TITLE_MAX),
    body: z.string().trim().min(1).max(BODY_MAX),
    /** A place inside the app. */
    link: z
      .string()
      .regex(/^\/[A-Za-z0-9/_?=&.-]*$/)
      .nullable(),
    /** E.164, only for one person. */
    phone: z
      .string()
      .regex(/^\+92\d{10}$/)
      .nullable(),
  })
  .refine((value) => value.audience !== "one" || value.phone !== null, { path: ["phone"] });
export type Message = z.infer<typeof messageSchema>;

export const reachSchema = z.object({ people: z.number(), with_push: z.number() });
export type Reach = z.infer<typeof reachSchema>;

export const sentSchema = z.object({ sent: z.number(), push: z.number() });
