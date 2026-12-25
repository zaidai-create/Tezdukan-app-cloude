"use client";

import { cn } from "cn";
import {
  ArrowRight,
  ChevronDown,
  Headset,
  MessageCircleQuestion,
  Search,
  SearchX,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { fit } from "@/lib/match";
import { canSpeak, speak, stopSpeaking } from "@/lib/speak";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { HelpQuestion, HelpTopic } from "./data";

import { TopicIcon } from "./topic-icon";

const pill =
  "relative inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors";

/** Questions by topic with a search over all three languages. */
export function HelpCentre({
  topics,
  failed,
  chatHref,
  contact,
}: {
  topics: HelpTopic[];
  /** The answers could not be read just now. */
  failed: boolean;
  /** The support chat of this reader. */
  chatHref: string;
  contact: ReactNode;
}) {
  const t = useTranslations("help");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const signedIn = useSignedIn();
  const voice = useVoice();

  const searching = query.trim().length > 0;
  const found = searching
    ? topics
        .flatMap((topic) => topic.questions)
        .map((item) => ({ item, score: fit(query, item.question, `${item.find} ${item.answer}`) }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .map(({ item }) => item)
    : [];
  const shown = picked ? topics.filter((topic) => topic.id === picked) : topics;

  const list = (questions: HelpQuestion[]) => (
    <ul className="divide-y divide-border/70 overflow-hidden rounded-lg border border-border/60 bg-surface shadow-card">
      {questions.map((item) => (
        <li key={item.id}>
          <Question item={item} chatHref={chatHref} signedIn={signedIn} voice={voice} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-primary"
          strokeWidth={1.75}
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value.slice(0, 80))}
          placeholder={t("search")}
          aria-label={t("search")}
          enterKeyHint="search"
          autoComplete="off"
          dir="auto"
          className="h-12 w-full rounded-full border border-border bg-surface ps-12 pe-12 text-base text-ink shadow-card outline-none placeholder:text-muted focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={t("clear")}
            className="absolute end-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted active:bg-subtle"
          >
            <X aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="lg:col-start-2 lg:row-start-1">{contact}</div>
        <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1">
          {topics.length === 0 ? (
            <EmptyState
              icon={MessageCircleQuestion}
              awning={false}
              title={failed ? t("failed") : t("none")}
              description={t("nothingHint")}
            />
          ) : searching ? (
            found.length > 0 ? (
              <section className="flex flex-col gap-2.5">
                <p role="status" className="num text-sm font-semibold text-muted">
                  {t("found", { count: found.length })}
                </p>
                {list(found)}
              </section>
            ) : (
              <EmptyState
                icon={SearchX}
                awning={false}
                title={t("nothing")}
                description={t("nothingHint")}
                action={
                  <Link href={chatHref} className={buttonVariants({ size: "lg" })}>
                    <Headset aria-hidden />
                    {t("chat")}
                  </Link>
                }
              />
            )
          ) : (
            <>
              <div
                role="radiogroup"
                aria-label={t("topics")}
                className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0"
              >
                <TopicChip on={picked === null} onPick={() => setPicked(null)} label={t("all")} />
                {topics.map((topic) => (
                  <TopicChip
                    key={topic.id}
                    on={picked === topic.id}
                    onPick={() => setPicked(topic.id)}
                    label={topic.name}
                    icon={topic.icon}
                  />
                ))}
              </div>
              {shown.map((topic) => (
                <section key={topic.id} className="flex flex-col gap-2.5">
                  <h2 className="flex items-center gap-2 font-heading text-lg font-bold text-ink">
                    <TopicIcon icon={topic.icon} className="size-5 text-primary-strong" />
                    {topic.name}
                  </h2>
                  {list(topic.questions)}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function TopicChip({
  on,
  onPick,
  label,
  icon,
}: {
  on: boolean;
  onPick: () => void;
  label: string;
  icon?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={cn(
        pill,
        "shrink-0 border whitespace-nowrap",
        on
          ? "border-primary bg-primary-soft text-primary-strong"
          : "border-border bg-surface text-ink",
      )}
    >
      {icon ? <TopicIcon icon={icon} className="size-4" /> : null}
      {label}
    </button>
  );
}

function Question({
  item,
  chatHref,
  signedIn,
  voice,
}: {
  item: HelpQuestion;
  chatHref: string;
  signedIn: boolean;
  voice: ReturnType<typeof useVoice>;
}) {
  const t = useTranslations("help");
  const reading = voice.reading === item.id;
  return (
    <details className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 font-semibold text-ink outline-none focus-visible:bg-subtle [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1" dir="auto">
          {item.question}
        </span>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-muted transition-transform duration-200 ease-out group-open:rotate-180"
          strokeWidth={1.75}
        />
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        <p className="text-base whitespace-pre-line text-ink/85" dir="auto">
          {item.answer}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {item.link ? (
            <Link href={item.link} className={cn(pill, "bg-action text-on-action")}>
              {t("open")}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" strokeWidth={1.75} />
            </Link>
          ) : null}
          {voice.on ? (
            <button
              type="button"
              onClick={() => (reading ? voice.stop() : voice.read(item.id, item.aloud))}
              className={cn(pill, "bg-primary-soft text-primary-strong")}
            >
              {reading ? (
                <Square aria-hidden className="size-4 fill-current" strokeWidth={1.75} />
              ) : (
                <Volume2 aria-hidden className="size-4.5" strokeWidth={1.75} />
              )}
              {reading ? t("stop") : t("listen")}
            </button>
          ) : null}
        </div>
        {signedIn ? <DidItHelp id={item.id} chatHref={chatHref} /> : null}
      </div>
    </details>
  );
}

/** "Did this help?": the team sees which answers to write better. No leads on to the chat. */
function DidItHelp({ id, chatHref }: { id: string; chatHref: string }) {
  const t = useTranslations("help");
  const [said, setSaid] = useState<boolean | null>(null);

  const say = async (helpful: boolean) => {
    const before = said;
    setSaid(helpful);
    haptic("tap");
    const { error } = await getSupabaseBrowserClient().rpc("rate_help", {
      p_question_id: id,
      p_helpful: helpful,
    });
    if (error) {
      setSaid(before);
      toast.error(t("voteFailed"));
    }
  };

  if (said === null) {
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
        <p className="me-1 text-sm text-muted">{t("helped")}</p>
        <button
          type="button"
          onClick={() => void say(true)}
          className={cn(pill, "border border-border bg-surface text-ink")}
        >
          <ThumbsUp aria-hidden className="size-4" strokeWidth={1.75} />
          {t("yes")}
        </button>
        <button
          type="button"
          onClick={() => void say(false)}
          className={cn(pill, "border border-border bg-surface text-ink")}
        >
          <ThumbsDown aria-hidden className="size-4" strokeWidth={1.75} />
          {t("no")}
        </button>
      </div>
    );
  }
  return (
    <div
      role="status"
      className="flex min-h-11 flex-wrap items-center gap-3 border-t border-border/70 pt-3 text-sm text-muted"
    >
      {said ? t("thanks") : t("sorry")}
      {said ? null : (
        <Link href={chatHref} className={cn(pill, "bg-action text-on-action")}>
          <Headset aria-hidden className="size-4" strokeWidth={1.75} />
          {t("chat")}
        </Link>
      )}
    </div>
  );
}

/** Only people who signed in can say whether it helped; visitors read the same answers. */
function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let here = true;
    void getSupabaseBrowserClient()
      .auth.getSession()
      .then(({ data }) => {
        if (here) setSignedIn(data.session !== null);
      });
    return () => {
      here = false;
    };
  }, []);
  return signedIn;
}

const never = () => () => undefined;

/** One answer is read aloud at a time, and none once the page is left. */
function useVoice() {
  const on = useSyncExternalStore(never, canSpeak, () => false);
  const [reading, setReading] = useState<string | null>(null);
  useEffect(() => stopSpeaking, []);
  return {
    on,
    reading,
    read: (id: string, { text, lang }: { text: string; lang: string }) => {
      setReading(id);
      speak(text, lang, () => setReading((current) => (current === id ? null : current)));
    },
    stop: () => {
      setReading(null);
      stopSpeaking();
    },
  };
}
