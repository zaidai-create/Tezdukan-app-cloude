"use client";

import { cn } from "cn";
import { ArrowRight, CalendarClock, Check, CircleAlert, Undo2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { AdminErrorKey } from "../core/types";
import { useChanges } from "../ui/use-changes";
import { type Decided, decide } from "./decide";
import type { TezCard } from "./schemas";

/** What became of a card. Waiting ones are still only written down. */
export type CardState =
  | { is: "waiting" | "busy"; problem?: AdminErrorKey }
  | { is: "done"; undo: string | null }
  | { is: "planned" | "cancelled" | "undone" };
export type CardStates = Record<string, CardState>;

/**
 * The changes Tez prepared, each with what it was and what it will be. Nothing has happened
 * until Confirm, which goes to the database with this person's own rights and PIN.
 */
export function ChangeCards({
  cards,
  states,
  onState,
}: {
  cards: TezCard[];
  states: CardStates;
  onState: (id: string, state: CardState) => void;
}) {
  const t = useTranslations("admin.tez.cards");
  const { withPin, undo } = useChanges();
  const [all, setAll] = useState(false);

  const answer = async (id: string, yes: boolean): Promise<boolean> => {
    onState(id, { is: "busy" });
    const failed: Decided = { ok: false, error: "generic", field: null };
    const result = await withPin(() => decide(id, yes).catch((): Decided => failed));
    if (!result.ok) {
      onState(id, { is: "waiting", problem: result.error });
      return false;
    }
    onState(
      id,
      result.status === "executed" ? { is: "done", undo: result.undo } : { is: result.status },
    );
    return true;
  };

  const waiting = cards.filter((card) => (states[card.id]?.is ?? "waiting") === "waiting");
  const confirmAll = async () => {
    setAll(true);
    // One after the other, in the order they were asked; the first refusal stops the rest.
    for (const card of waiting) if (!(await answer(card.id, true))) break;
    setAll(false);
  };

  return (
    <div className="flex w-full flex-col gap-2.5">
      {cards.map((card) => {
        const state = states[card.id] ?? { is: "waiting" as const };
        const over = state.is === "cancelled" || state.is === "undone";
        return (
          <section
            key={card.id}
            aria-label={card.title}
            className={cn(
              "rounded-[18px] border border-border/60 bg-surface p-4 shadow-card transition-opacity",
              over && "opacity-60",
            )}
          >
            <h3 className="text-base font-semibold text-pretty text-ink" dir="auto">
              {card.title}
            </h3>
            {card.at ? (
              <p className="num mt-1 flex items-center gap-1.5 text-sm font-medium text-awning-ink">
                <CalendarClock aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                {t("later", { at: card.at })}
              </p>
            ) : null}
            <dl className="mt-2 flex flex-col gap-2">
              {card.lines.map((line) => (
                <div key={line.field}>
                  <dt className="text-sm text-muted">{line.label}</dt>
                  <dd className="num flex flex-wrap items-center gap-x-2 text-base break-words text-ink">
                    {line.before !== null && line.before !== line.after ? (
                      <>
                        <bdi className="text-muted line-through decoration-border-strong">
                          {line.before}
                        </bdi>
                        <ArrowRight
                          aria-label={t("becomes")}
                          className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                          strokeWidth={1.75}
                        />
                      </>
                    ) : null}
                    <bdi className="font-semibold whitespace-pre-line">{line.after}</bdi>
                  </dd>
                </div>
              ))}
            </dl>

            {"problem" in state && state.problem ? <Problem error={state.problem} /> : null}

            {state.is === "waiting" || state.is === "busy" ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  variant="ghost"
                  disabled={state.is === "busy" || all}
                  onClick={() => void answer(card.id, false)}
                >
                  <X aria-hidden strokeWidth={1.75} />
                  {t("no")}
                </Button>
                <Button
                  variant={card.strong ? "danger" : "primary"}
                  loading={state.is === "busy"}
                  disabled={all && state.is !== "busy"}
                  onClick={() => void answer(card.id, true)}
                >
                  <Check aria-hidden strokeWidth={1.75} />
                  {t("confirm")}
                </Button>
              </div>
            ) : (
              <div className="mt-3 flex min-h-11 items-center justify-between gap-3 border-t border-border/60 pt-2">
                <p
                  role="status"
                  className={cn(
                    "text-sm font-semibold",
                    over ? "text-muted" : "text-primary-strong",
                  )}
                >
                  {t(`state.${state.is}`)}
                </p>
                {state.is === "done" && state.undo ? (
                  <UndoOne
                    onUndo={async () => {
                      if (state.undo && (await undo([state.undo])))
                        onState(card.id, { is: "undone" });
                    }}
                  />
                ) : null}
              </div>
            )}
          </section>
        );
      })}
      {waiting.length > 1 ? (
        <Button size="lg" loading={all} onClick={() => void confirmAll()}>
          {t("confirmAll", { count: waiting.length })}
        </Button>
      ) : null}
    </div>
  );
}

function UndoOne({ onUndo }: { onUndo: () => Promise<void> }) {
  const t = useTranslations("admin.saved");
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={busy}
      onClick={() => {
        setBusy(true);
        void onUndo().finally(() => setBusy(false));
      }}
    >
      <Undo2 aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
      {t("undo")}
    </Button>
  );
}

function Problem({ error }: { error: AdminErrorKey }) {
  const t = useTranslations("admin.errors");
  return (
    <p
      role="alert"
      className="mt-3 flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink"
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      {t(error)}
    </p>
  );
}
