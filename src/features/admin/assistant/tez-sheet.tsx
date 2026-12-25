"use client";

import { cn } from "cn";
import { ArrowUp, ArrowUpRight, ChevronRight, Mic, RotateCcw, Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { SpeedLines } from "@/components/brand/speed-lines";
import { useMunshi } from "@/components/munshi/munshi-store";
import { VoiceScreen } from "@/components/munshi/voice-screen";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { speechLang } from "@/i18n/locales";
import { Link, usePathname } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { speak } from "@/lib/speak";
import { leavePanel } from "../lock/client";
import { ChangeCards, type CardState, type CardStates } from "./cards";
import { type Idea, ideasFor } from "./ideas";
import { type Ask, answerSchema, type TezAnswer, tezErrors } from "./schemas";

type Turn = { id: number; asked: string } & (
  { is: "waiting" } | { is: "answered"; answer: TezAnswer } | { is: "failed"; problem: Problem }
);
type Problem = (typeof tezErrors)[number] | "offline";

type Talk = { turns: Turn[]; states: CardStates };
const fresh: Talk = { turns: [], states: {} };

/** Turns sent along with a question, so "and yesterday?" is understood. */
const REMEMBER = 6;

/**
 * What the last turns were, the way they left this browser: the server sent back the versions
 * without names. What became of the cards is counted, not told.
 */
function historyOf({ turns, states }: Talk): Ask["history"] {
  return turns
    .flatMap((turn) => (turn.is === "answered" ? [turn.answer] : []))
    .slice(-REMEMBER)
    .flatMap(({ heard, said, cards }) => {
      const count = (is: CardState["is"][]) =>
        cards.filter((card) => is.includes(states[card.id]?.is ?? "waiting")).length;
      const after =
        cards.length === 0
          ? ""
          : `\n(Cards: ${count(["done"])} confirmed and done, ${count(["planned"])} planned, ${count(["cancelled", "undone"])} not wanted, ${count(["waiting", "busy"])} still waiting for Confirm.)`;
      return [
        { role: "user" as const, text: heard },
        { role: "munshi" as const, text: `${said}${after}` },
      ];
    });
}

async function ask(message: string, screen: string, talk: Talk): Promise<TezAnswer | Problem> {
  const last = talk.turns.findLast((turn) => turn.is === "answered");
  const body: Ask = {
    message,
    screen,
    history: historyOf(talk),
    ...(last?.is === "answered" ? { memo: last.answer.memo } : null),
  };
  try {
    const response = await fetch("/api/tez", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json: unknown = await response.json().catch(() => null);
    const answer = answerSchema.safeParse(json);
    if (response.ok && answer.success) return answer.data;
    return (
      z.object({ error: z.enum(tezErrors) }).safeParse(json).data?.error ?? "agent_unavailable"
    );
  } catch {
    return "offline";
  }
}

/** Urdu is read by an Urdu voice, the rest by the panel's own. */
const voiceOf = (text: string) => (/[\u0600-\u06ff]/.test(text) ? speechLang.ur : speechLang.en);

/**
 * Tez inside the control panel. The talk stays while the panel is open on this device, also when
 * the sheet is closed; locking the panel loads the page anew, which forgets it.
 */
export function TezSheet({ name, desks }: { name: string; desks: readonly string[] }) {
  const t = useTranslations("admin.tez");
  const { open, setOpen, listenOnOpen, draft } = useMunshi();
  const wide = useMediaQuery("(min-width: 1024px)");
  const [talk, setTalk] = useState<Talk>(fresh);
  const nextId = useRef(1);
  const path = usePathname();

  const send = useCallback(
    async (raw: string) => {
      const asked = raw.trim();
      if (!asked || talk.turns.at(-1)?.is === "waiting") return;
      const id = nextId.current++;
      const set = (turn: Turn) =>
        setTalk((now) => ({ ...now, turns: now.turns.map((old) => (old.id === id ? turn : old)) }));
      setTalk((now) => ({ ...now, turns: [...now.turns, { id, asked, is: "waiting" }] }));
      const answer = await ask(asked, path, talk);
      if (typeof answer !== "string") return set({ id, asked, is: "answered", answer });
      set({ id, asked, is: "failed", problem: answer });
      if (answer === "panel_locked") void leavePanel();
    },
    [path, talk],
  );

  const onState = useCallback(
    (id: string, state: CardState) =>
      setTalk((now) => ({ ...now, states: { ...now.states, [id]: state } })),
    [],
  );

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        data-admin-sheet=""
        side={wide ? "end" : "bottom"}
        showCloseButton
        className={cn(wide ? "lg:max-w-lg" : "h-[92dvh]")}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <SheetHeader className="flex flex-row items-center gap-3 pe-14">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
            <SpeedLines className="w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>{t("subtitle")}</SheetDescription>
          </div>
          {talk.turns.length > 0 ? (
            <button
              type="button"
              onClick={() => setTalk(fresh)}
              aria-label={t("again")}
              title={t("again")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-subtle hover:text-ink"
            >
              <RotateCcw aria-hidden className="size-5" strokeWidth={1.75} />
            </button>
          ) : null}
        </SheetHeader>
        <TezTalk
          name={name}
          ideas={ideasFor(path, desks)}
          talk={talk}
          draft={draft}
          listenOnOpen={listenOnOpen}
          onSend={(text) => void send(text)}
          onState={onState}
          onLeave={() => setOpen(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

/** Mounted anew each time the sheet opens, so a question typed in Ctrl+K stands in the box. */
function TezTalk({
  name,
  ideas,
  talk: { turns, states },
  draft,
  listenOnOpen,
  onSend,
  onState,
  onLeave,
}: {
  name: string;
  ideas: Idea[];
  talk: Talk;
  draft: string;
  listenOnOpen: boolean;
  onSend: (text: string) => void;
  onState: (id: string, state: CardState) => void;
  onLeave: () => void;
}) {
  const t = useTranslations("admin.tez");
  const munshi = useTranslations("munshi");
  const [input, setInput] = useState(draft);
  const listRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLDivElement>(null);
  const sending = turns.at(-1)?.is === "waiting";

  const send = (text: string) => {
    if (!text.trim() || sending) return;
    setInput("");
    onSend(text);
  };

  // People here speak Urdu, whatever language the panel is written in.
  const speech = useVoiceInput(speechLang.ur, {
    onEnd: (heard) => {
      if (heard) send(heard);
    },
  });
  const { start: startListening, cancel: cancelListening } = speech;
  useEffect(() => {
    if (listenOnOpen) startListening();
    return cancelListening;
  }, [listenOnOpen, startListening, cancelListening]);

  useScrollToLast(listRef, lastRef, `${turns.length}-${turns.at(-1)?.is}`);

  if (speech.status === "listening" || speech.status === "working") {
    return (
      <SheetBody>
        <VoiceScreen
          working={speech.status === "working"}
          transcript={speech.transcript}
          note={t("voiceNote")}
          onCancel={speech.cancel}
          onDone={speech.stop}
        />
      </SheetBody>
    );
  }

  return (
    <>
      <SheetBody>
        <div
          ref={listRef}
          className="flex h-full flex-col gap-4 overflow-y-auto pb-2"
          aria-live="polite"
        >
          {turns.length === 0 ? (
            <Welcome name={name} ideas={ideas} onPick={send} />
          ) : (
            turns.map((turn, index) => (
              <div
                key={turn.id}
                ref={index === turns.length - 1 ? lastRef : undefined}
                className="flex flex-col gap-3"
              >
                <p
                  className="max-w-[85%] self-end rounded-[20px] rounded-ee-md bg-action px-4 py-2.5 text-base break-words whitespace-pre-line text-on-action"
                  dir="auto"
                >
                  {turn.asked}
                </p>
                {turn.is === "waiting" ? (
                  <div className="flex items-center gap-2 self-start rounded-[20px] bg-subtle px-4 py-3 text-sm text-muted">
                    <SpeedLines animated className="w-7" />
                    {t("looking")}
                  </div>
                ) : turn.is === "failed" ? (
                  <div className="flex max-w-[90%] flex-col items-start gap-2 self-start rounded-[20px] rounded-es-md bg-danger-soft px-4 py-3 text-base text-danger-ink">
                    <p>{t(`problems.${turn.problem}`)}</p>
                    {["busy", "offline", "agent_unavailable"].includes(turn.problem) ? (
                      <button
                        type="button"
                        onClick={() => send(turn.asked)}
                        className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 text-sm font-semibold text-ink shadow-card"
                      >
                        {t("retry")}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <Reply answer={turn.answer} states={states} onState={onState} onLeave={onLeave} />
                )}
              </div>
            ))
          )}
          {speech.status === "denied" ? (
            <p className="rounded-md bg-awning-soft px-3 py-2 text-sm text-awning-ink">
              {munshi("micDenied")}
            </p>
          ) : null}
        </div>
      </SheetBody>

      <SheetFooter className="flex-col gap-2 border-t-0 pt-1">
        <form
          className="flex w-full items-end gap-2 rounded-[26px] border border-border bg-surface p-1.5 ps-4 shadow-card focus-within:border-primary focus-within:ring-3 focus-within:ring-ring"
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
        >
          <label className="sr-only" htmlFor="tez-input">
            {t("inputLabel")}
          </label>
          <textarea
            id="tez-input"
            rows={1}
            maxLength={2000}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send(input);
              }
            }}
            placeholder={t("placeholder")}
            dir="auto"
            className="field-sizing-content max-h-32 min-h-12 flex-1 resize-none bg-transparent py-3 text-base text-ink outline-none placeholder:text-muted"
          />
          {speech.supported && !input.trim() ? (
            <RoundButton
              label={munshi("talk")}
              onClick={() => {
                haptic("tap");
                speech.start();
              }}
            >
              <Mic aria-hidden className="size-5" strokeWidth={1.75} />
            </RoundButton>
          ) : (
            <RoundButton label={munshi("send")} submit disabled={!input.trim() || sending}>
              <ArrowUp aria-hidden className="size-5" strokeWidth={2} />
            </RoundButton>
          )}
        </form>
        <p className="text-center text-xs text-pretty text-muted">{t("privacy")}</p>
      </SheetFooter>
    </>
  );
}

/** The newest question at the top, its answer below it: a long answer is read from its start. */
function useScrollToLast(
  list: RefObject<HTMLDivElement | null>,
  last: RefObject<HTMLDivElement | null>,
  when: string,
) {
  useEffect(() => {
    if (!list.current || !last.current) return;
    list.current.scrollTo({
      top: last.current.offsetTop - list.current.offsetTop,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [list, last, when]);
}

function Welcome({
  name,
  ideas,
  onPick,
}: {
  name: string;
  ideas: Idea[];
  onPick: (text: string) => void;
}) {
  const t = useTranslations("admin.tez");
  return (
    <div className="flex min-h-full flex-col justify-between gap-8 pt-3">
      <div className="font-heading text-3xl leading-tight font-bold text-balance">
        <p className="text-ink" dir="auto">
          {name ? t("hello", { name }) : t("helloPlain")}
        </p>
        <p className="text-muted">{t("helpLine")}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {ideas.map((idea) => {
          const text = t(`ideas.${idea}`);
          return (
            <li key={idea}>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onPick(text);
                }}
                className="flex min-h-13 w-full items-center gap-3 rounded-[18px] border border-border/60 bg-surface px-4 py-2.5 text-start shadow-card transition-transform duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none"
              >
                <span className="min-w-0 flex-1 text-base font-medium text-ink">{text}</span>
                <ArrowUpRight
                  aria-hidden
                  className="size-5 shrink-0 text-muted rtl:-scale-x-100"
                  strokeWidth={1.75}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Reply({
  answer,
  states,
  onState,
  onLeave,
}: {
  answer: TezAnswer;
  states: CardStates;
  onState: (id: string, state: CardState) => void;
  onLeave: () => void;
}) {
  const t = useTranslations("munshi");
  return (
    <div className="flex w-full flex-col items-start gap-2.5">
      {answer.reply ? (
        <div className="flex max-w-[92%] flex-col gap-1.5 rounded-[20px] rounded-es-md bg-subtle px-4 py-3 text-base text-ink">
          <p className="num break-words whitespace-pre-line" dir="auto">
            {answer.reply}
          </p>
        </div>
      ) : null}
      {answer.cards.length > 0 ? (
        <ChangeCards cards={answer.cards} states={states} onState={onState} />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {answer.links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={onLeave}
            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-primary-soft px-4 text-sm font-semibold text-primary-strong"
          >
            <bdi>{link.label}</bdi>
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        ))}
        {answer.reply ? (
          <button
            type="button"
            onClick={() => speak(answer.reply, voiceOf(answer.reply))}
            aria-label={t("readAloud")}
            className="inline-flex size-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <Volume2 aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RoundButton({
  label,
  submit = false,
  disabled,
  onClick,
  children,
}: {
  label: string;
  submit?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type={submit ? "submit" : "button"}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="sheen flex size-12 shrink-0 items-center justify-center rounded-full bg-action text-on-action shadow-glow inset-shadow-edge transition-transform duration-150 ease-out active:scale-95 disabled:opacity-50 disabled:shadow-none"
    >
      {children}
    </button>
  );
}
