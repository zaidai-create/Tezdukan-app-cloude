"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Switch } from "@/components/ui/switch";
import {
  buildPatch,
  changedFields,
  type FieldInput,
  type FieldProblem,
  type FieldSpec,
  toInput,
  limitsOf,
} from "../core/fields";
import type { Change } from "../core/types";
import { Field } from "../ui/fields";
import { SegmentChoice } from "../ui/segments";
import { useChanges } from "../ui/use-changes";
import { type Tongue, tongueOf, tongues } from "./tongues";

/**
 * A page of settings is one draft: switches and boxes move at once on screen (and in the phone
 * beside them), and nothing reaches the app until "Save and go live". "flags" is the older
 * feature_flags table, saved field by field.
 */
export type DraftGroup = {
  specs: FieldSpec[];
  value: Record<string, unknown>;
  canEdit: boolean;
};
export type DraftGroups = Record<string, DraftGroup>;

type Edits = Record<string, Record<string, FieldInput>>;
type Problems = Record<string, Record<string, FieldProblem | "refused">>;

type DraftValue = {
  groups: DraftGroups;
  read: (group: string, field: string) => FieldInput;
  /** What the app has now, before the edits. */
  saved: (group: string, field: string) => FieldInput;
  set: (group: string, field: string, value: FieldInput) => void;
  problem: (group: string, field: string) => string | null;
  changed: { group: string; field: string }[];
  discard: () => void;
  /** The changes, checked; null when a box needs another look (it is marked). */
  build: () => Change[] | null;
  save: () => Promise<boolean>;
  plan: (at: string) => Promise<boolean>;
  pending: boolean;
};

const DraftContext = createContext<DraftValue | null>(null);

export function useDraft(): DraftValue {
  const draft = useContext(DraftContext);
  if (!draft) throw new Error("useDraft needs a DraftProvider");
  return draft;
}

const specOf = (groups: DraftGroups, group: string, field: string) =>
  groups[group]?.specs.find((spec) => spec.name === field);

export function DraftProvider({ groups, children }: { groups: DraftGroups; children: ReactNode }) {
  const t = useTranslations("admin");
  const { run, plan, pending } = useChanges();
  const [edits, setEdits] = useState<Edits>({});
  const [problems, setProblems] = useState<Problems>({});
  // After a save the page reads the new values; only then are the edits let go of, so nothing
  // jumps back for a moment.
  const [seen, setSeen] = useState(groups);
  const [letGo, setLetGo] = useState(false);
  if (seen !== groups) {
    setSeen(groups);
    if (letGo) {
      setLetGo(false);
      setEdits({});
    }
  }
  const latest = useRef(groups);
  useEffect(() => {
    latest.current = groups;
  }, [groups]);

  const saved = useCallback(
    (group: string, field: string): FieldInput => {
      const spec = specOf(groups, group, field);
      return spec ? toInput(spec, groups[group]?.value[field]) : "";
    },
    [groups],
  );
  const read = useCallback(
    (group: string, field: string): FieldInput => edits[group]?.[field] ?? saved(group, field),
    [edits, saved],
  );
  const set = useCallback(
    (group: string, field: string, value: FieldInput) => {
      setLetGo(false);
      setEdits((current) => ({
        ...(letGo ? {} : current),
        [group]: { ...(letGo ? {} : current[group]), [field]: value },
      }));
      setProblems((current) => {
        const { [field]: _fixed, ...rest } = current[group] ?? {};
        return { ...current, [group]: rest };
      });
    },
    [letGo],
  );

  const inputs = useCallback(
    (group: string, edited: boolean) =>
      Object.fromEntries(
        (groups[group]?.specs ?? []).map((spec) => [
          spec.name,
          edited ? read(group, spec.name) : saved(group, spec.name),
        ]),
      ),
    [groups, read, saved],
  );

  const changed = useMemo(
    () =>
      Object.entries(groups).flatMap(([group, { specs }]) =>
        changedFields(specs, inputs(group, false), inputs(group, true)).map((spec) => ({
          group,
          field: spec.name,
        })),
      ),
    [groups, inputs],
  );

  useEffect(() => {
    if (changed.length === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed.length]);

  const build = (): Change[] | null => {
    const wrong: Problems = {};
    const changes: Change[] = [];
    for (const [group, { specs }] of Object.entries(groups)) {
      const built = buildPatch(specs, inputs(group, false), inputs(group, true), false);
      if (Object.keys(built.problems).length > 0) wrong[group] = built.problems;
      if (Object.keys(built.patch).length === 0) continue;
      if (group === "flags") {
        for (const [key, enabled] of Object.entries(built.patch)) {
          changes.push({ kind: "flag", target: { key }, patch: { enabled } });
        }
      } else {
        changes.push({ kind: "setting", target: { key: group }, patch: built.patch });
      }
    }
    setProblems(wrong);
    if (Object.keys(wrong).length > 0) {
      const [group, fields] = Object.entries(wrong)[0] ?? ["", {}];
      focusOn(group, Object.keys(fields)[0] ?? "");
      return null;
    }
    return changes;
  };

  const finish = (before: DraftGroups) => {
    if (latest.current === before) setLetGo(true);
    else setEdits({});
  };

  const save = async () => {
    const changes = build();
    if (!changes || changes.length === 0) return false;
    const before = latest.current;
    const answer = await run(changes, t("saved.live", { count: changed.length }));
    if (answer.ok) {
      finish(before);
      return true;
    }
    const at = changes[answer.undo.length];
    if (answer.field && at?.target.key) {
      setProblems({ [at.target.key]: { [answer.field]: "refused" } });
      focusOn(at.target.key, answer.field);
    }
    return false;
  };

  const later = async (at: string) => {
    const changes = build();
    if (!changes || changes.length === 0) return false;
    const done = await plan(changes, at);
    if (done) setEdits({});
    return done;
  };

  const problem = (group: string, field: string) => {
    const found = problems[group]?.[field];
    if (!found) return null;
    const spec = specOf(groups, group, field);
    return spec ? t(`form.problems.${found}`, limitsOf(spec)) : null;
  };

  return (
    <DraftContext.Provider
      value={{
        groups,
        read,
        saved,
        set,
        problem,
        changed,
        discard: () => {
          setEdits({});
          setProblems({});
        },
        build,
        save,
        plan: later,
        pending,
      }}
    >
      {children}
    </DraftContext.Provider>
  );
}

/** Brings the box with a problem into view. */
function focusOn(group: string, field: string) {
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLElement>(`[data-draft="${group}.${field}"]`);
    box?.scrollIntoView({ block: "center", behavior: "smooth" });
    box
      ?.querySelector<HTMLElement>("input, textarea, button, [tabindex]")
      ?.focus({ preventScroll: true });
  });
}

/** One box of a setting. */
export function DraftField({
  group,
  field,
  label,
  className,
}: {
  group: string;
  field: string;
  /** Shorter than the setting's own name, where the place already says what it belongs to. */
  label?: string;
  className?: string;
}) {
  const draft = useDraft();
  const spec = specOf(draft.groups, group, field);
  if (!spec) return null;
  return (
    <div
      data-draft={`${group}.${field}`}
      className={cn("min-w-0", !spec.half && "sm:col-span-2", className)}
    >
      <Field
        spec={label ? { ...spec, label } : spec}
        value={draft.read(group, field)}
        problem={draft.problem(group, field)}
        disabled={!draft.groups[group]?.canEdit || draft.pending}
        onChange={(value) => draft.set(group, field, value)}
      />
    </div>
  );
}

/** A setting that is on or off, as a row: what it is, what it does, the switch. */
export function DraftSwitch({
  group,
  field,
  tile,
  hintOn,
  hintOff,
  danger = false,
}: {
  group: string;
  field: string;
  tile?: ReactNode;
  /** What it means right now, by position. Falls back on the spec's hint. */
  hintOn?: string;
  hintOff?: string;
  /** On is the unusual, careful state (maintenance): the switch turns red. */
  danger?: boolean;
}) {
  const draft = useDraft();
  const spec = specOf(draft.groups, group, field);
  if (!spec) return null;
  const on = draft.read(group, field) === true;
  const id = `draft-${group}-${field}`;
  const hint = (on ? hintOn : hintOff) ?? spec.hint;
  return (
    <div
      data-draft={`${group}.${field}`}
      className="flex min-h-16 items-center gap-3 px-4 py-3 lg:px-5"
    >
      {tile}
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-base font-semibold text-ink">{spec.label}</span>
        {hint ? <span className="block text-sm text-pretty text-muted">{hint}</span> : null}
      </label>
      <Switch
        id={id}
        checked={on}
        disabled={!draft.groups[group]?.canEdit || draft.pending}
        onCheckedChange={(value) => draft.set(group, field, value)}
        className={danger ? "data-[state=checked]:bg-danger-ink" : undefined}
      />
    </div>
  );
}

/** The same words in three languages, one box at a time. A dot marks the ones written. */
export function DraftWords({ group, base }: { group: string; base: string }) {
  const t = useTranslations("admin.settings");
  const draft = useDraft();
  const wrong = tongues.find((tongue) => draft.problem(group, `${base}_${tongue}`));
  const [chosen, setChosen] = useState<Tongue>(tongueOf(useLocale()));
  const [shownWrong, setShownWrong] = useState<Tongue | undefined>();
  if (wrong !== shownWrong) {
    setShownWrong(wrong);
    if (wrong) setChosen(wrong);
  }
  const field = `${base}_${chosen}`;
  const spec = specOf(draft.groups, group, field);
  if (!spec) return null;
  const written = tongues.filter((tongue) => draft.read(group, `${base}_${tongue}`) !== "");
  return (
    <div data-draft={`${group}.${field}`} className="grid min-w-0 grid-cols-1 gap-2 sm:col-span-2">
      <Field
        spec={spec}
        value={draft.read(group, field)}
        problem={draft.problem(group, field)}
        disabled={!draft.groups[group]?.canEdit || draft.pending}
        onChange={(value) => draft.set(group, field, value)}
        corner={
          <SegmentChoice
            label={t("tongue")}
            value={chosen}
            onChange={setChosen}
            options={tongues.map((tongue) => ({
              value: tongue,
              label: t(`tongues.${tongue}`),
              mark: written.includes(tongue),
            }))}
          />
        }
      />
      {written.length > 0 && written.length < 3 ? (
        <p className="text-sm text-muted">{t("missingTongues")}</p>
      ) : null}
    </div>
  );
}
