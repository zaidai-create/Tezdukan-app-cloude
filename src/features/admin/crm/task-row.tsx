"use client";

import { cn } from "cn";
import { CalendarClock, Check, NotebookPen } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate, formatTime } from "@/lib/format";
import { fromLocalMoment } from "../core/fields";
import { Ago } from "../ui/ago";
import { IconTile } from "../ui/panel";
import { useChanges } from "../ui/use-changes";
import { daysUntil, dueState, momentIn, morningIn, quickDays } from "./due";
import { taskIcons } from "./looks";
import type { Colleague, LeadStage, Subject, Task } from "./schemas";
import { taskTitle } from "./task-title";
import { TouchSheet } from "./touch-sheet";

/**
 * One thing to do: what, for whom, and by when. Ticking it off takes one tap; "What happened?"
 * also keeps what came of it, and "Later" gives it another day.
 */
export function TaskRow({
  task,
  subject,
  stage,
  colleagues,
  now,
  about,
  contact,
  compact = false,
}: {
  task: Task;
  subject: Subject;
  stage?: LeadStage;
  colleagues: Colleague[];
  /** When the page was read, so the server and the browser agree on what is late. */
  now: number;
  /** The name of whom it is about, linked; left out on their own page. */
  about?: ReactNode;
  /** Call and WhatsApp. */
  contact?: ReactNode;
  compact?: boolean;
}) {
  const t = useTranslations("admin");
  const { run, pending } = useChanges();
  const [gone, setGone] = useState(false);
  const done = task.done_at !== null || gone;
  const state = dueState(task.due_at, now);
  const days = daysUntil(task.due_at, now);

  const tick = async () => {
    setGone(true);
    const answer = await run(
      [
        {
          kind: "entity",
          target: { entity: "task", id: task.id },
          patch: { done_at: done ? null : new Date().toISOString() },
        },
      ],
      done ? undefined : t("crm.tasks.doneToast"),
    );
    if (!answer.ok) setGone(false);
  };

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3.5 transition-opacity duration-200 lg:px-5",
        gone && "opacity-50",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={t("crm.tasks.tick", { title: taskTitle(t, task) })}
        disabled={pending}
        onClick={() => void tick()}
        className={cn(
          "relative flex size-7 shrink-0 items-center justify-center self-start rounded-full border-2 transition-colors outline-none after:absolute after:-inset-2.5 focus-visible:ring-2 focus-visible:ring-ring",
          done
            ? "border-primary bg-primary text-on-action"
            : state === "late"
              ? "border-danger-ink text-danger-ink hover:bg-danger-soft"
              : "border-border-strong text-muted hover:bg-glass-hover",
        )}
      >
        {done ? <Check aria-hidden className="size-4" strokeWidth={3} /> : null}
      </button>
      {compact ? null : (
        <span className="self-start max-lg:hidden">
          <IconTile
            icon={taskIcons[task.kind]}
            size="sm"
            colour={
              task.done_at
                ? "green"
                : state === "late"
                  ? "brick"
                  : state === "today"
                    ? "amber"
                    : "ocean"
            }
          />
        </span>
      )}
      <div className="min-w-0 flex-1 basis-40 lg:basis-56">
        <p
          dir="auto"
          className={cn(
            "match-parent text-base font-semibold text-pretty text-ink",
            done && "text-muted line-through decoration-1",
          )}
        >
          {taskTitle(t, task)}
        </p>
        {about}
        <p
          className={cn(
            "num mt-0.5 flex items-center gap-x-1.5 text-sm",
            state === "late" && !done ? "font-semibold text-danger-ink" : "text-muted",
          )}
        >
          {task.done_at ? (
            <>
              <span>{t("crm.tasks.done")}</span>
              <Ago value={task.done_at} />
            </>
          ) : (
            <span className="shrink-0">
              {state === "late"
                ? t("crm.tasks.late", { days: -days })
                : days === 0
                  ? t("crm.tasks.today")
                  : days === 1
                    ? t("crm.tasks.tomorrow")
                    : t("crm.tasks.on", { date: formatDate(task.due_at) })}
              {state === "late" ? null : (
                <>
                  {" · "}
                  <bdi dir="ltr">{formatTime(task.due_at)}</bdi>
                </>
              )}
            </span>
          )}
          {(task.done_by ?? task.assigned) ? (
            <>
              <span aria-hidden>·</span>
              <span dir="auto" className="min-w-0 truncate font-normal text-muted">
                {(task.done_by ?? task.assigned)?.name}
              </span>
            </>
          ) : null}
        </p>
      </div>
      {task.done_at || !contact ? null : (
        <span className="shrink-0 max-sm:-me-2 max-sm:self-start">{contact}</span>
      )}
      {task.done_at ? null : (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:ps-10">
          <LaterMenu task={task} now={now} disabled={pending} />
          <TouchSheet
            subject={subject}
            stage={stage}
            tasks={[task]}
            from={task}
            colleagues={colleagues}
            variant="soft"
            size="sm"
          >
            <NotebookPen aria-hidden strokeWidth={1.75} />
            {t("crm.touch.title")}
          </TouchSheet>
        </div>
      )}
    </li>
  );
}

/** Another day for it. */
function LaterMenu({ task, now, disabled }: { task: Task; now: number; disabled: boolean }) {
  const t = useTranslations("admin.crm");
  const { run, pending } = useChanges();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(() => morningIn(1, now));
  const move = async (iso: string) => {
    setOpen(false);
    await run(
      [{ kind: "entity", target: { entity: "task", id: task.id }, patch: { due_at: iso } }],
      t("tasks.movedTo", { date: formatDate(iso) }),
    );
  };
  const own = fromLocalMoment(at);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" disabled={disabled} loading={pending}>
          <CalendarClock aria-hidden strokeWidth={1.75} />
          {t("tasks.later")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-1 p-2">
        {quickDays.map((days) => (
          <button
            key={days}
            type="button"
            onClick={() => void move(momentIn(days, Date.now()))}
            className="flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-start text-base font-semibold text-ink outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t(days === 1 ? "whens.tomorrow" : days === 3 ? "whens.days3" : "whens.week")}
            <span className="num text-sm font-normal text-muted">
              {formatDate(momentIn(days, now))}
            </span>
          </button>
        ))}
        <div className="mt-1 flex items-center gap-2 border-t border-border px-1 pt-2">
          <Input
            type="datetime-local"
            aria-label={t("whens.own")}
            value={at}
            className="num min-w-0 flex-1"
            onChange={(event) => setAt(event.target.value)}
          />
          <Button
            size="icon"
            variant="soft"
            aria-label={t("tasks.setTime")}
            disabled={!own}
            onClick={() => (own ? void move(own) : undefined)}
          >
            <Check aria-hidden strokeWidth={2} />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
