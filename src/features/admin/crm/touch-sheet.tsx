"use client";

import type { VariantProps } from "class-variance-authority";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { FieldSpec } from "../core/fields";
import { fromLocalMoment } from "../core/fields";
import { Field } from "../ui/fields";
import { SegmentChoice } from "../ui/segments";
import { useChanges } from "../ui/use-changes";
import { showProblem } from "../ui/show-problem";
import { logTouch } from "./actions";
import { momentIn, morningIn } from "./due";
import {
  type Colleague,
  handStages,
  isHandStage,
  leadStages,
  type LeadStage,
  type LostReason,
  lostReasons,
  type Outcome,
  outcomes,
  type StageHere,
  type Subject,
  type Task,
  type TaskKind,
  taskKinds,
  type TouchKind,
  touchKinds,
} from "./schemas";
import { taskTitle } from "./task-title";

type Look = VariantProps<typeof buttonVariants>;
const whens = ["none", "tomorrow", "days3", "week", "own"] as const;
type When = (typeof whens)[number];
const daysOf: Record<"tomorrow" | "days3" | "week", number> = { tomorrow: 1, days3: 3, week: 7 };

type TouchProps = {
  subject: Subject;
  /** Follow-ups still open: ticked when this deals with them. */
  tasks: Task[];
  /** Only for a lead: where it stands now. */
  stage?: LeadStage;
  colleagues: Colleague[];
  /** The follow-up this was opened from. */
  from?: Task;
};

/**
 * "What happened?": what was done, what came of it, and what happens next, on one sheet. Written
 * right after the call, while it is still fresh; two taps are enough.
 */
export function TouchSheet({
  children,
  variant = "primary",
  size = "md",
  className,
  ...touch
}: TouchProps & {
  children: ReactNode;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.crm");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("touch.title")}</SheetTitle>
            <p dir="auto" className="truncate match-parent text-sm text-muted">
              {touch.subject.name}
            </p>
          </SheetHeader>
          <TouchForm {...touch} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

/** How far a lead has come by what was just done. Never moves it back. */
function stageAfter(now: LeadStage, kind: TouchKind, outcome: Outcome | null): StageHere | null {
  if (!isHandStage(now) || now === "lost") return null;
  const reached: StageHere | null =
    outcome === "no_answer" || outcome === null
      ? null
      : kind === "visit"
        ? "visited"
        : kind === "note"
          ? null
          : "contacted";
  return reached && leadStages.indexOf(reached) > leadStages.indexOf(now) ? reached : null;
}

function TouchForm({
  subject,
  tasks,
  stage,
  colleagues,
  from,
  onDone,
}: TouchProps & { onDone: () => void }) {
  const t = useTranslations("admin");
  const id = useId();
  const { explain, undo } = useChanges();
  const [opened] = useState(() => Date.now());
  const [pending, setPending] = useState(false);
  const [kind, setKind] = useState<TouchKind>(
    from && from.kind !== "other" ? from.kind : from ? "note" : "call",
  );
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [body, setBody] = useState("");
  const [ticked, setTicked] = useState<string[]>(from ? [from.id] : []);
  // What the form suggests until someone chooses otherwise.
  const [ownStage, setOwnStage] = useState<StageHere | null>(null);
  const [reason, setReason] = useState<LostReason | null>(null);
  const [ownWhen, setOwnWhen] = useState<When | null>(null);
  const [at, setAt] = useState(() => morningIn(1, opened));
  const [nextKind, setNextKind] = useState<TaskKind | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [who, setWho] = useState(colleagues.find((person) => person.me)?.id ?? "");
  const [problem, setProblem] = useState<"words" | "outcome" | "reason" | "when" | "title" | null>(
    null,
  );

  const suggested = stage ? stageAfter(stage, kind, outcome) : null;
  const nextStage = ownStage ?? suggested;
  const when =
    ownWhen ?? (outcome === "no_answer" || outcome === "call_back" ? "tomorrow" : "none");
  const kindNext = nextKind ?? (kind === "note" ? "call" : kind);
  const words = title ?? t(`crm.next.${kindNext}`, { name: subject.name });

  const save = async () => {
    const wrong =
      kind === "note" && body.trim() === ""
        ? "words"
        : kind !== "note" && outcome === null && body.trim() === ""
          ? "outcome"
          : nextStage === "lost" && stage !== "lost" && reason === null
            ? "reason"
            : when === "own" && !fromLocalMoment(at)
              ? "when"
              : when !== "none" && words.trim().length < 2
                ? "title"
                : null;
    setProblem(wrong);
    if (wrong) return;
    setPending(true);
    const answer = await logTouch({
      subject: subject.kind,
      id: subject.id,
      kind,
      outcome: kind === "note" ? null : outcome,
      body,
      done: ticked,
      next:
        when === "none"
          ? null
          : {
              kind: kindNext,
              title: words.trim().slice(0, 200),
              due_at:
                when === "own"
                  ? (fromLocalMoment(at) ?? momentIn(1, opened))
                  : momentIn(daysOf[when], opened),
              assigned_to: who || null,
            },
      stage: nextStage !== null && nextStage !== stage ? nextStage : null,
      lost_reason: nextStage === "lost" ? reason : null,
    }).catch(() => null);
    setPending(false);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    const line = answer.undo;
    toast.success(
      t("crm.touch.saved"),
      line
        ? {
            duration: 8000,
            action: { label: t("crm.touch.undoMove"), onClick: () => void undo([line]) },
          }
        : undefined,
    );
    onDone();
  };

  const whoSpec: FieldSpec = {
    kind: "pick",
    name: "assigned_to",
    label: t("fields.assigned_to"),
    options: colleagues.map((person) => ({
      value: person.id,
      label: person.me ? t("crm.me", { name: person.name }) : person.name,
    })),
    none: t("crm.nobody"),
  };
  const warn = (which: typeof problem) =>
    problem === which && which !== null ? (
      <p role="alert" data-problem="" className="text-sm text-danger-ink">
        {t(`crm.touch.problems.${which}`)}
      </p>
    ) : null;

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
        showProblem(event.currentTarget);
      }}
    >
      <SheetBody className="flex flex-col gap-7">
        <Part title={t("crm.touch.did")}>
          <SegmentChoice
            label={t("crm.touch.did")}
            value={kind}
            disabled={pending}
            onChange={(next) => {
              setKind(next);
              setProblem(null);
            }}
            options={touchKinds.map((item) => ({ value: item, label: t(`crm.touches.${item}`) }))}
          />
        </Part>
        {kind === "note" ? null : (
          <Part title={t("crm.touch.outcome")}>
            <ChoiceChips
              label={t("crm.touch.outcome")}
              options={outcomes}
              value={outcome}
              onChange={(next) => {
                setOutcome(next);
                setProblem(null);
              }}
              render={(item) => t(`crm.outcomes.${item}`)}
            />
            {warn("outcome")}
          </Part>
        )}
        <Part title={t("crm.touch.words")} htmlFor={`${id}-body`}>
          <Textarea
            id={`${id}-body`}
            dir="auto"
            rows={3}
            maxLength={2000}
            value={body}
            aria-invalid={problem === "words" || undefined}
            placeholder={t("crm.touch.placeholder")}
            onChange={(event) => {
              setBody(event.target.value);
              setProblem(null);
            }}
          />
          {warn("words")}
        </Part>
        {tasks.length > 0 ? (
          <Part title={t("crm.touch.dealt")}>
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
              {tasks.map((task) => (
                <li key={task.id}>
                  <label
                    htmlFor={`${id}-${task.id}`}
                    className="flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2 transition-colors hover:bg-subtle"
                  >
                    <Checkbox
                      id={`${id}-${task.id}`}
                      checked={ticked.includes(task.id)}
                      onCheckedChange={(on) =>
                        setTicked((list) =>
                          on === true
                            ? [...list, task.id]
                            : list.filter((item) => item !== task.id),
                        )
                      }
                    />
                    <span dir="auto" className="min-w-0 flex-1 match-parent text-base text-ink">
                      {taskTitle(t, task)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Part>
        ) : null}
        {stage && isHandStage(stage) ? (
          <Part title={t("crm.touch.stage")}>
            <ChoiceChips
              label={t("crm.touch.stage")}
              options={handStages}
              value={nextStage ?? stage}
              onChange={(next) => {
                setOwnStage(next);
                setProblem(null);
              }}
              render={(item) => t(`options.stage.${item}`)}
            />
            {nextStage === "lost" && stage !== "lost" ? (
              <div className="flex flex-col gap-2 pt-2">
                <p className="text-sm font-semibold text-ink">{t("crm.lostWhy")}</p>
                <ChoiceChips
                  label={t("crm.lostWhy")}
                  options={lostReasons}
                  value={reason}
                  onChange={(next) => {
                    setReason(next);
                    setProblem(null);
                  }}
                  render={(item) => t(`options.lost_reason.${item}`)}
                />
                {warn("reason")}
              </div>
            ) : null}
          </Part>
        ) : null}
        <Part title={t("crm.touch.next")}>
          <ChoiceChips
            label={t("crm.touch.next")}
            options={whens}
            value={when}
            onChange={(next) => {
              setOwnWhen(next);
              setProblem(null);
            }}
            render={(item) => t(`crm.whens.${item}`)}
          />
          {when === "none" ? null : (
            <div className="flex flex-col gap-4 pt-2">
              {when === "own" ? (
                <Field
                  spec={{ kind: "moment", name: "due_at", label: t("fields.due_at") }}
                  value={at}
                  problem={problem === "when" ? t("crm.touch.problems.when") : null}
                  onChange={(value) => setAt(typeof value === "string" ? value : "")}
                />
              ) : null}
              <SegmentChoice
                label={t("crm.touch.how")}
                value={kindNext}
                onChange={setNextKind}
                options={taskKinds.map((item) => ({
                  value: item,
                  label: t(`options.kind.${item}`),
                }))}
              />
              <Field
                spec={{ kind: "text", name: "title", label: t("crm.touch.todo"), max: 200 }}
                value={words}
                problem={problem === "title" ? t("crm.touch.problems.title") : null}
                onChange={(value) => setTitle(typeof value === "string" ? value : "")}
              />
              <Field
                spec={whoSpec}
                value={who}
                onChange={(value) => setWho(typeof value === "string" ? value : "")}
              />
            </div>
          )}
        </Part>
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3">
        <Button type="submit" loading={pending} className="min-w-32">
          {t("form.save")}
        </Button>
      </div>
    </form>
  );
}

function Part({
  title,
  htmlFor,
  children,
}: {
  title: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  const words = <span className="font-heading text-base font-semibold text-ink">{title}</span>;
  return (
    <div className="flex min-w-0 flex-col items-stretch gap-2.5">
      {htmlFor ? <label htmlFor={htmlFor}>{words}</label> : <p>{words}</p>}
      {children}
    </div>
  );
}
