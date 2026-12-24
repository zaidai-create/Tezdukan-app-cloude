"use client";

import { MessageSquareQuote, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ChatThread } from "@/features/chat/components/chat-thread";
import { useInsertText } from "@/features/chat/insert";
import type { ConversationDetail } from "@/features/chat/schemas";
import { replyLanguage } from "@/features/support-ai/language";
import { useMediaQuery } from "@/hooks/use-media-query";
import { fit } from "@/lib/match";
import { SegmentChoice } from "../ui/segments";

const tongues = ["en", "ur", "roman"] as const;
type Tongue = (typeof tongues)[number];
const names: Record<Tongue, "en" | "ur" | "ur-Latn"> = { en: "en", ur: "ur", roman: "ur-Latn" };

export type Answer = {
  id: string;
  /** What the team calls it, or the question it answers. */
  title: string;
  topic_id: string | null;
  words: { en: string; ur: string | null; roman: string | null };
};

/** Chips that fit beside "Answers" before one has to look for them. */
const CHIPS = 6;

/** The chat with the team's own tools: ready answers in the language the person writes in. */
export function StaffThread({
  initial,
  topic,
  replies,
  help,
  actions,
}: {
  initial: ConversationDetail;
  /** What the chat is about; those answers come first. */
  topic: string | null;
  replies: Answer[];
  help: Answer[];
  actions: ReactNode;
}) {
  return (
    <ChatThread
      initial={initial}
      backHref="/admin/support"
      quickReplies={[]}
      orderBasePath="/admin/orders/b2b"
      supportWhatsapp={null}
      as="staff"
      actions={actions}
      tools={<Answers start={tongueOf(initial)} topic={topic} replies={replies} help={help} />}
    />
  );
}

/** English, Urdu or Roman Urdu: whatever their own last words were written in. */
function tongueOf({ messages }: ConversationDetail): Tongue {
  const last = messages.findLast((message) =>
    ["user", "shop", "org"].includes(message.sender_side),
  );
  if (!last) return "ur";
  const language = replyLanguage(last.body);
  return language === "English" ? "en" : language === "Roman Urdu" ? "roman" : "ur";
}

const textOf = (answer: Answer, tongue: Tongue) => answer.words[tongue] ?? answer.words.en;

function Answers({
  start,
  topic,
  replies,
  help,
}: {
  start: Tongue;
  topic: string | null;
  replies: Answer[];
  help: Answer[];
}) {
  const t = useTranslations("admin");
  const insert = useInsertText();
  const [open, setOpen] = useState(false);
  const [tongue, setTongue] = useState(start);
  const [query, setQuery] = useState("");
  const wide = useMediaQuery("(min-width: 768px)");
  const near = (answer: Answer) =>
    answer.topic_id !== null && answer.topic_id === topic ? 0 : answer.topic_id === null ? 1 : 2;
  const byTopic = (list: Answer[]) => [...list].sort((a, b) => near(a) - near(b));
  const chips = byTopic(replies)
    .filter((answer) => topic === null || near(answer) < 2)
    .slice(0, CHIPS);
  const found = (list: Answer[]) =>
    byTopic(list).filter(
      (answer) =>
        fit(query, answer.title, [answer.words.en, answer.words.ur, answer.words.roman].join(" ")) >
        0,
    );
  const use = (answer: Answer) => {
    setOpen(false);
    setQuery("");
    insert(textOf(answer, tongue));
  };
  const groups = [
    { title: t("support.tabs.replies"), rows: found(replies) },
    { title: t("support.tabs.questions"), rows: found(help) },
  ].filter((group) => group.rows.length > 0);
  const chip =
    "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap outline-none after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <>
      <div className="-mx-1 flex scrollbar-none gap-2 overflow-x-auto px-1 pb-0.5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`${chip} border border-primary/40 bg-primary-soft text-primary-strong`}
        >
          <MessageSquareQuote aria-hidden className="size-4" strokeWidth={1.75} />
          {t("support.answers")}
        </button>
        {chips.map((answer) => (
          <button
            key={answer.id}
            type="button"
            onClick={() => insert(textOf(answer, tongue))}
            className={`${chip} border border-border bg-surface text-ink`}
          >
            {answer.title}
          </button>
        ))}
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("support.answers")}</SheetTitle>
            <p className="text-sm text-muted">{t("support.answersHint")}</p>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-5">
            <SegmentChoice
              label={t("support.language")}
              options={tongues.map((value) => ({
                value,
                label: t(`options.locale.${names[value]}`),
              }))}
              value={tongue}
              onChange={setTongue}
            />
            <div className="relative">
              <Search
                aria-hidden
                className="absolute inset-y-0 start-4 my-auto size-5 text-muted"
                strokeWidth={1.75}
              />
              <Input
                type="search"
                aria-label={t("support.searchHelp")}
                placeholder={t("support.searchHelp")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="ps-12"
              />
            </div>
            {groups.length === 0 ? (
              <p className="py-4 text-center text-base text-muted">{t("support.noQuestion")}</p>
            ) : null}
            {groups.map((group) => (
              <section key={group.title} className="flex flex-col gap-1.5">
                <h3 className="text-sm font-semibold text-muted">{group.title}</h3>
                <ul className="flex flex-col divide-y divide-border">
                  {group.rows.map((answer) => (
                    <li key={answer.id}>
                      <button
                        type="button"
                        onClick={() => use(answer)}
                        className="block w-full rounded-md px-2 py-3 text-start outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          dir="auto"
                          className="block match-parent text-base font-semibold text-ink"
                        >
                          {answer.title}
                        </span>
                        <span
                          dir="auto"
                          className="line-clamp-3 match-parent text-base text-pretty text-muted"
                        >
                          {textOf(answer, tongue)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
