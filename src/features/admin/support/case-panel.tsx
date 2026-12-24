"use client";

import { cn } from "cn";
import { ArrowRightLeft, Bot, Check, Flame, MessagesSquare, NotebookPen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { StarRow } from "@/components/ui/star-pick";
import { Switch } from "@/components/ui/switch";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Link, useRouter } from "@/i18n/navigation";
import type { FieldGroup, FieldSpec, Option } from "../core/fields";
import type { PatchValue } from "../core/types";
import { Ago } from "../ui/ago";
import { EditSheet } from "../ui/edit-sheet";
import { Field } from "../ui/fields";
import { Panel } from "../ui/panel";
import { useChanges } from "../ui/use-changes";
import type { Helper } from "./data";
import type { CareCase } from "./schemas";
import { TakeButton } from "./take-button";

const NONE = "none";

/** This question: what it is about, who answers, how long it has waited, and what came before. */
export function CasePanel({
  current,
  past,
  people,
  topics,
  stays,
}: {
  current: CareCase | null;
  past: CareCase[];
  people: Helper[];
  topics: Option[];
  /** This person still sees the chat after giving it to somebody else (owners). */
  stays: boolean;
}) {
  const t = useTranslations("admin");
  const { run, pending } = useChanges();
  const ids = useId();
  // Until the page has read the new values, show what was chosen.
  const [moved, setMoved] = useState<{ from: CareCase | null; patch: Partial<CareCase> }>();
  const shown = current && moved?.from === current ? { ...current, ...moved.patch } : current;
  const me = people.find((person) => person.me);

  if (!shown || !current) {
    return (
      <Panel icon={MessagesSquare} colour="ocean" title={t("support.thisChat")}>
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2 text-base text-pretty text-muted">
            <Bot
              aria-hidden
              className="mt-0.5 size-5 shrink-0 text-primary-strong"
              strokeWidth={1.75}
            />
            {t("support.withTez")}
          </p>
          <Past past={past} topics={topics} />
        </div>
      </Panel>
    );
  }

  const save = async (patch: Record<string, PatchValue>, look: Partial<CareCase>) => {
    setMoved({ from: current, patch: look });
    const answer = await run([
      { kind: "entity", target: { entity: "case", id: current.id }, patch },
    ]);
    if (!answer.ok) setMoved(undefined);
  };
  const noteGroups: FieldGroup[] = [
    {
      fields: [
        {
          kind: "long",
          name: "note",
          label: t("support.note"),
          hint: t("support.noteHint"),
          max: 500,
          rows: 4,
        },
      ],
    },
  ];

  return (
    <Panel icon={MessagesSquare} colour="ocean" title={t("support.thisChat")} flush>
      <div className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 px-4 py-3 lg:px-5">
          <span
            className={cn("text-base font-semibold", shown.late ? "text-danger-ink" : "text-ink")}
          >
            {t(
              shown.waiting_since === null
                ? "support.states.answered"
                : shown.late
                  ? "support.states.late"
                  : "support.states.waiting",
            )}
          </span>
          <Ago
            value={shown.waiting_since ?? shown.answered_at ?? shown.asked_at}
            className="text-sm text-muted"
          />
        </div>

        <div className="flex flex-col gap-2.5 px-4 py-3 lg:px-5">
          <span className="min-w-0">
            <span className="block text-sm text-muted">{t("support.helper")}</span>
            <span dir="auto" className="block match-parent text-base font-semibold text-ink">
              {shown.assigned
                ? shown.mine
                  ? t("support.you")
                  : shown.assigned.name
                : t("support.nobody")}
            </span>
            {shown.handed_by ? (
              <span className="block text-sm text-muted">
                {t("support.from", { name: `\u2068${shown.handed_by.name}\u2069` })}
              </span>
            ) : null}
          </span>
          <span className="flex flex-wrap gap-2">
            {shown.mine || !me ? null : <TakeButton id={current.id} me={me.id} />}
            <HandOver current={current} people={people} stays={stays} />
          </span>
        </div>

        <div className="flex flex-col gap-1.5 px-4 py-3 lg:px-5">
          <label htmlFor={`${ids}-topic`} className="text-sm text-muted">
            {t("support.topic")}
          </label>
          <Select
            value={shown.topic_id ?? NONE}
            disabled={pending}
            onValueChange={(value) => {
              const topic_id = value === NONE ? null : value;
              void save({ topic_id }, { topic_id });
            }}
          >
            <SelectTrigger id={`${ids}-topic`} className="glass-well w-full border-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("support.noTopic")}</SelectItem>
              {topics.map((topic) => (
                <SelectItem key={topic.value} value={topic.value}>
                  {topic.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex min-h-14 items-center gap-3 px-4 py-2.5 lg:px-5">
          <Flame
            aria-hidden
            className={cn(
              "size-5 shrink-0",
              shown.priority === "urgent" ? "text-danger-ink" : "text-muted",
            )}
            strokeWidth={1.75}
          />
          <label
            htmlFor={`${ids}-urgent`}
            className="min-w-0 flex-1 cursor-pointer text-base font-semibold text-ink"
          >
            {t("support.urgent")}
            <span className="block text-sm font-normal text-muted">{t("support.urgentHint")}</span>
          </label>
          <Switch
            id={`${ids}-urgent`}
            checked={shown.priority === "urgent"}
            disabled={pending}
            onCheckedChange={(on) => {
              const priority = on ? "urgent" : "normal";
              void save({ priority }, { priority });
            }}
          />
        </div>

        {shown.order ? (
          <Link
            href={`/admin/orders/customer/${shown.order.id}`}
            className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 outline-none hover:bg-glass-hover focus-visible:bg-glass-hover lg:px-5"
          >
            <span className="text-sm text-muted">{t("support.order")}</span>
            <bdi dir="ltr" className="num text-base font-semibold text-primary-strong">
              {shown.order.number}
            </bdi>
          </Link>
        ) : null}

        <div className="flex items-start justify-between gap-2 px-4 py-3 lg:px-5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-muted">{t("support.note")}</span>
            <span
              dir="auto"
              className={cn(
                "block match-parent text-base break-words whitespace-pre-wrap",
                shown.note ? "text-ink" : "text-muted",
              )}
            >
              {shown.note ?? t("support.noNote")}
            </span>
          </span>
          <EditSheet
            entity="case"
            id={current.id}
            title={t("support.note")}
            groups={noteGroups}
            values={current}
            later={false}
            variant="ghost"
            size="icon"
            className="-me-2 shrink-0"
          >
            <NotebookPen aria-hidden strokeWidth={1.75} />
            <span className="sr-only">{t("support.writeNote")}</span>
          </EditSheet>
        </div>
        {past.length > 0 ? (
          <div className="px-4 py-3 lg:px-5">
            <Past past={past} topics={topics} />
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

/** Questions the team finished for them before, with the stars they gave. */
function Past({ past, topics }: { past: CareCase[]; topics: Option[] }) {
  const t = useTranslations("admin.support");
  const [all, setAll] = useState(false);
  if (past.length === 0) return null;
  const rows = all ? past : past.slice(0, 3);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">{t("before", { count: past.length })}</p>
      <ul className="flex flex-col gap-3">
        {rows.map((item) => (
          <li key={item.id} className="min-w-0">
            <span className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="text-base font-semibold text-ink">
                {topics.find((topic) => topic.value === item.topic_id)?.label ?? t("noTopic")}
              </span>
              {item.stars ? (
                <StarRow
                  value={item.stars}
                  label={t("team.gave", { count: item.stars })}
                  className="[&_svg]:size-4"
                />
              ) : null}
            </span>
            <span className="flex min-w-0 text-sm text-muted">
              {item.assigned ? (
                <>
                  <span dir="auto" className="truncate">
                    {item.assigned.name}
                  </span>
                  <span className="shrink-0 px-1">·</span>
                </>
              ) : null}
              <Ago value={item.closed_at ?? item.asked_at} />
            </span>
            {item.said ? (
              <span dir="auto" className="block match-parent text-base text-pretty text-ink">
                {item.said}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {past.length > rows.length ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
          {t("showAll")}
        </Button>
      ) : null}
    </div>
  );
}

/** Another colleague answers from here on, with a word about what they should know. */
function HandOver({
  current,
  people,
  stays,
}: {
  current: CareCase;
  people: Helper[];
  stays: boolean;
}) {
  const t = useTranslations("admin");
  const router = useRouter();
  const wide = useMediaQuery("(min-width: 768px)");
  const { run, pending } = useChanges();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState(current.note ?? "");
  const others = people.filter((person) => !person.me && person.id !== current.assigned?.id);
  const spec: FieldSpec = {
    kind: "long",
    name: "note",
    label: t("support.note"),
    hint: t("support.noteHint"),
    max: 500,
    rows: 3,
  };

  const give = async () => {
    if (!to) return;
    const person = people.find((item) => item.id === to);
    const patch: Record<string, PatchValue> = { assigned_to: to === NONE ? null : to };
    if (note.trim() !== (current.note ?? "")) patch.note = note.trim() || null;
    const answer = await run(
      [{ kind: "entity", target: { entity: "case", id: current.id }, patch }],
      person
        ? t("support.handed", { name: `\u2068${person.name}\u2069` })
        : t("support.backToList"),
    );
    if (!answer.ok) return;
    setOpen(false);
    // A colleague's chat is closed to them now; the toast still has Undo.
    if (!stays && person) router.push("/admin/support");
  };

  const choices = [
    ...others.map((person) => ({
      id: person.id,
      name: person.name,
      hint: `${t(person.on_duty ? "support.duty.on" : "support.duty.off")} · ${t("support.openChats", { count: person.open })}`,
      here: person.on_duty,
    })),
    ...(current.assigned
      ? [{ id: NONE, name: t("support.nobody"), hint: t("support.nobodyHint"), here: false }]
      : []),
  ];

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={choices.length === 0}
        onClick={() => {
          setTo(null);
          setNote(current.note ?? "");
          setOpen(true);
        }}
      >
        <ArrowRightLeft aria-hidden strokeWidth={1.75} />
        {t("support.handOver")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>{t("support.handOver")}</SheetTitle>
            <p className="text-sm text-muted">{t("support.handOverHint")}</p>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-6">
            <div
              role="radiogroup"
              aria-label={t("support.helper")}
              className="flex flex-col divide-y divide-border rounded-lg border border-border"
            >
              {choices.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  aria-checked={to === choice.id}
                  onClick={() => setTo(choice.id)}
                  className="flex min-h-16 items-center gap-3 px-4 py-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      choice.here ? "bg-primary-strong" : "bg-border-strong",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      dir="auto"
                      className="block truncate match-parent text-base font-semibold text-ink"
                    >
                      {choice.name}
                    </span>
                    <span className="block text-sm text-muted">{choice.hint}</span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border-2",
                      to === choice.id
                        ? "border-primary bg-primary text-on-action"
                        : "border-border-strong",
                    )}
                  >
                    {to === choice.id ? <Check className="size-4" strokeWidth={3} /> : null}
                  </span>
                </button>
              ))}
            </div>
            <Field
              spec={spec}
              value={note}
              onChange={(value) => setNote(typeof value === "string" ? value : "")}
            />
          </SheetBody>
          <div className="pb-safe flex shrink-0 items-center justify-end gap-3 border-t border-border bg-surface px-5 py-3">
            <Button disabled={!to} loading={pending} onClick={() => void give()}>
              {t("support.handOver")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
