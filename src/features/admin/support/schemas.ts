import { z } from "zod";

/** waiting: for the team · answered: by the team · tez: the assistant answers · done: closed. */
export const chatStates = ["waiting", "answered", "tez", "done"] as const;
export type ChatState = (typeof chatStates)[number];

/** The lists of the chat page, in the order of their tabs. */
export const chatViews = ["waiting", "mine", "free", "answered", "tez", "done", "all"] as const;
export type ChatView = (typeof chatViews)[number];

const person = z.object({ id: z.uuid(), name: z.string() });

/** One question from the moment it reached the team until it was solved. */
export const caseSchema = z.object({
  id: z.uuid(),
  topic_id: z.uuid().nullable(),
  priority: z.enum(["normal", "urgent"]),
  opened_by: z.enum(["person", "team"]),
  assigned: person.nullable(),
  mine: z.boolean(),
  /** The colleague who gave it to them. */
  handed_by: person.nullable(),
  note: z.string().nullable(),
  asked_at: z.string(),
  waiting_since: z.string().nullable(),
  /** Waiting longer than the team promised itself. */
  late: z.boolean(),
  answered_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  stars: z.number().nullable(),
  said: z.string().nullable(),
  order: z.object({ id: z.uuid(), number: z.string() }).nullable(),
});
export type CareCase = z.infer<typeof caseSchema>;
