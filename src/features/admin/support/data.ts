import "server-only";
import { z } from "zod";
import { conversationCardSchema } from "@/features/chat/schemas";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { read } from "../core/rpc";

/** waiting: for the team · answered: by the team · tez: the assistant answers · done: closed. */
export const chatStates = ["waiting", "answered", "tez", "done"] as const;
export const chatViews = [...chatStates, "all"] as const;
export type ChatView = (typeof chatViews)[number];
export const CHATS_PER_PAGE = 40;

const chatRowSchema = conversationCardSchema.extend({ state: z.enum(chatStates) });
export type ChatRow = z.infer<typeof chatRowSchema>;

export const getChats = (
  { query, view }: { query?: string; view: ChatView },
  page = 1,
  size = CHATS_PER_PAGE,
) =>
  read(
    "admin_chats",
    { p_query: query, p_view: view, p_limit: size, p_offset: (page - 1) * size },
    z.object({
      counts: z.record(z.enum(chatViews), z.number()),
      total: z.number(),
      rows: z.array(chatRowSchema),
    }),
  );

const whoSchema = z.object({
  user_id: z.uuid().nullable(),
  shop_id: z.uuid().nullable(),
  org_id: z.uuid().nullable(),
});

/** Whose chat it is: a person, a dukan or a distributor. Null when the chat is not there. */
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
