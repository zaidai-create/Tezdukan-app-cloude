import "server-only";
import { cache } from "react";
import { z } from "zod";
import { conversationCardSchema } from "@/features/chat/schemas";
import { helpAudiences } from "@/features/help/topics";
import { wordsFor } from "@/features/help/words";
import type { Locale } from "@/i18n/locales";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { idOf } from "../core/params";
import type { Period } from "../core/period";
import { read } from "../core/rpc";
import { type CareCase, caseSchema, chatStates, chatViews, type ChatView } from "./schemas";

export const CHATS_PER_PAGE = 40;

const chatRowSchema = conversationCardSchema.extend({
  state: z.enum(chatStates),
  topic_id: z.uuid().nullable(),
  /** The question the team has open here, or the last one it finished. */
  case: caseSchema.nullable(),
});
export type ChatRow = z.infer<typeof chatRowSchema>;

export const getChats = async (
  filter: { view: ChatView; query?: string; topic?: string | null; who?: string | null },
  page = 1,
  size = CHATS_PER_PAGE,
) => {
  const list = await read(
    "admin_care_chats",
    {
      p_view: filter.view,
      p_query: filter.query,
      p_topic: idOf(filter.topic ?? undefined) ?? undefined,
      p_who: idOf(filter.who ?? undefined) ?? undefined,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      counts: z.record(z.enum(chatViews), z.number()),
      total: z.number(),
      /** When I came on duty; null when I am not. */
      duty: z.string().nullable(),
      on_duty: z.number(),
      rows: z.array(chatRowSchema),
    }),
  );
  return { ...list, now: Date.now() };
};

const whoSchema = z.object({
  user_id: z.uuid().nullable(),
  shop_id: z.uuid().nullable(),
  org_id: z.uuid().nullable(),
});

/**
 * Whose chat it is: a person, a dukan or a distributor. Null when the chat is not there, or
 * when a colleague has it and this helper may not read it.
 */
export async function getChatOwner(id: string) {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("user_id, shop_id, org_id")
    .eq("id", id)
    .eq("kind", "support")
    .maybeSingle();
  if (error) throw new Error(`conversations: ${error.message}`);
  return whoSchema.nullable().parse(data);
}

const helperSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  me: z.boolean(),
  on_duty: z.boolean(),
  open: z.number(),
});
export type Helper = z.infer<typeof helperSchema>;

/** What the team knows about one chat: the open question, the earlier ones, who could take it. */
export const getChatCase = async (id: string) => {
  const chat = await read(
    "admin_care_chat",
    { p_id: id },
    z.object({
      case: caseSchema.nullable(),
      past: z.array(caseSchema),
      people: z.array(helperSchema),
      answer_minutes: z.number(),
    }),
  );
  return { ...chat, now: Date.now() };
};

const words = {
  name: z.string(),
  name_ur: z.string().nullable(),
  name_roman: z.string().nullable(),
};
const topicSchema = z.object({
  id: z.uuid(),
  key: z.string().nullable(),
  ...words,
  icon: z.string(),
  sort_order: z.number(),
  is_active: z.boolean(),
  questions: z.number(),
});
export type CareTopic = z.infer<typeof topicSchema>;

const questionSchema = z.object({
  id: z.uuid(),
  topic_id: z.uuid(),
  question: z.string(),
  question_ur: z.string().nullable(),
  question_roman: z.string().nullable(),
  answer: z.string(),
  answer_ur: z.string().nullable(),
  answer_roman: z.string().nullable(),
  audiences: z.array(z.enum(helpAudiences)),
  link: z.string().nullable(),
  sort_order: z.number(),
  is_published: z.boolean(),
  helped: z.number(),
  not_helped: z.number(),
});
export type HelpQuestion = z.infer<typeof questionSchema>;

const replySchema = z.object({
  id: z.uuid(),
  topic_id: z.uuid().nullable(),
  title: z.string(),
  body: z.string(),
  body_ur: z.string().nullable(),
  body_roman: z.string().nullable(),
  sort_order: z.number(),
  is_active: z.boolean(),
});
export type ReadyReply = z.infer<typeof replySchema>;

/** The help centre as the team sees it: hidden answers too, and what readers thought of them. */
export const getHelpDesk = cache(() =>
  read(
    "admin_help",
    {},
    z.object({
      topics: z.array(topicSchema),
      questions: z.array(questionSchema),
      replies: z.array(replySchema),
    }),
  ),
);

export const topicName = (
  topic: Pick<CareTopic, "name" | "name_ur" | "name_roman">,
  locale: Locale,
) => wordsFor(locale, { en: topic.name, ur: topic.name_ur, roman: topic.name_roman });

const refSchema = z.object({ id: z.uuid(), name: z.string() });
const memberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  on_team: z.boolean(),
  me: z.boolean(),
  duty_since: z.string().nullable(),
  duty_minutes: z.number(),
  chats: z.number(),
  finished: z.number(),
  messages: z.number(),
  /** The usual (median) wait for their first answer, in minutes. */
  first_minutes: z.number().nullable(),
  in_time: z.number().nullable(),
  stars: z.number().nullable(),
  ratings: z.number(),
  open: z.number(),
  waiting: z.number(),
});
export type CareMember = z.infer<typeof memberSchema>;

const teamSchema = z.object({
  everybody: z.boolean(),
  answer_minutes: z.number(),
  people: z.array(memberSchema),
  totals: z
    .object({
      chats: z.number(),
      answered: z.number(),
      first_minutes: z.number().nullable(),
      in_time: z.number().nullable(),
      stars: z.number().nullable(),
      ratings: z.number(),
      waiting: z.number(),
      late: z.number(),
      free: z.number(),
      on_duty: z.number(),
      tez: z.number(),
      tez_alone: z.number(),
    })
    .nullable(),
  topics: z.array(
    z.object({ topic_id: z.uuid().nullable(), chats: z.number(), stars: z.number().nullable() }),
  ),
  days: z.array(z.object({ day: z.string(), chats: z.number() })),
  said: z.array(
    z.object({
      conversation_id: z.uuid(),
      name: z.string().nullable(),
      stars: z.number(),
      said: z.string().nullable(),
      at: z.string(),
      who: refSchema.nullable(),
    }),
  ),
});
export type CareTeam = z.infer<typeof teamSchema>;

/** How the desk did in these days. An owner reads everybody, an employee their own line. */
export const getCareTeam = (period: Pick<Period, "from" | "to">) =>
  read("admin_care_team", { p_from: period.from, p_to: period.to }, teamSchema);

/** Every question of these days, for the file (owners only). */
export const getCareCases = (period: Pick<Period, "from" | "to">, page: number, size: number) =>
  read(
    "admin_care_cases",
    {
      p_from: period.from,
      p_to: period.to,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    z.object({
      total: z.number(),
      rows: z.array(
        z.object({
          asked_at: z.string(),
          name: z.string().nullable(),
          phone: z.string().nullable(),
          topic: z.string().nullable(),
          priority: z.string(),
          who: z.string().nullable(),
          first_minutes: z.number().nullable(),
          closed_at: z.string().nullable(),
          stars: z.number().nullable(),
          said: z.string().nullable(),
          opened_by: z.string(),
        }),
      ),
    }),
  );

export type { CareCase };
