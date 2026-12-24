import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import type { Locale } from "@/i18n/locales";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { HELP_TAG } from "./tag";
import type { HelpAudience } from "./topics";
import { aloudFor, wordsFor, type Written } from "./words";

export type HelpQuestion = {
  id: string;
  question: string;
  answer: string;
  /** Where in the app the answer sends people. */
  link: string | null;
  /** The question in the other languages, so it is found however it is typed. */
  find: string;
  aloud: { text: string; lang: string };
};
export type HelpTopic = {
  id: string;
  name: string;
  icon: string;
  questions: HelpQuestion[];
};

/**
 * The help centre for one kind of reader: the topics that have an answer for them. Kept by the
 * team in the control panel and part of the static page, so it is cached; a change there expires
 * it. Null when it could not be read: the page then offers the chat.
 */
export async function getHelp(audience: HelpAudience, locale: Locale): Promise<HelpTopic[] | null> {
  "use cache";
  cacheTag(HELP_TAG);
  try {
    const supabase = createClient<Database>(
      publicEnv.NEXT_PUBLIC_SUPABASE_URL,
      publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    const [topics, questions] = await Promise.all([
      supabase
        .from("care_topics")
        .select("id, name, name_ur, name_roman, icon")
        .eq("is_active", true)
        .order("sort_order")
        .order("name")
        .abortSignal(AbortSignal.timeout(4000)),
      supabase
        .from("help_questions")
        .select(
          "id, topic_id, question, question_ur, question_roman, answer, answer_ur, answer_roman, link",
        )
        .eq("is_published", true)
        .contains("audiences", [audience])
        .order("sort_order")
        .order("question")
        .abortSignal(AbortSignal.timeout(4000)),
    ]);
    if (topics.error) throw new Error(topics.error.message);
    if (questions.error) throw new Error(questions.error.message);
    cacheLife({ stale: 300, revalidate: 300, expire: 60 * 60 * 24 * 30 });
    return topics.data
      .map((topic) => ({
        id: topic.id,
        name: wordsFor(locale, { en: topic.name, ur: topic.name_ur, roman: topic.name_roman }),
        icon: topic.icon,
        questions: questions.data
          .filter((row) => row.topic_id === topic.id)
          .map((row) => {
            const answer: Written = { en: row.answer, ur: row.answer_ur, roman: row.answer_roman };
            return {
              id: row.id,
              question: wordsFor(locale, {
                en: row.question,
                ur: row.question_ur,
                roman: row.question_roman,
              }),
              answer: wordsFor(locale, answer),
              link: row.link,
              find: [row.question, row.question_ur, row.question_roman].filter(Boolean).join(" "),
              aloud: aloudFor(locale, answer),
            };
          }),
      }))
      .filter((topic) => topic.questions.length > 0);
  } catch {
    cacheLife({ stale: 30, revalidate: 30, expire: 60 * 60 });
    return null;
  }
}

/** The same answers as plain text, for the assistants. They translate what they need. */
export async function helpText(audience: HelpAudience): Promise<string> {
  const topics = (await getHelp(audience, "en")) ?? [];
  return topics
    .map(
      (topic) =>
        `## ${topic.name}\n${topic.questions
          .map((item) => `Q: ${item.question}\nA: ${item.answer}`)
          .join("\n")}`,
    )
    .join("\n\n");
}
