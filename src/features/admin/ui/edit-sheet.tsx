"use client";

import type { VariantProps } from "class-variance-authority";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useRouter } from "@/i18n/navigation";
import {
  buildPatch,
  changedFields,
  type FieldGroup,
  type FieldInput,
  type FieldProblem,
  type FieldSpec,
  inputOf,
  isAsked,
  limitsOf,
} from "../core/fields";
import type { PatchValue } from "../core/types";
import { Field } from "./fields";
import { FormPreview, type Preview } from "./form-preview";
import { LaterButton } from "./later-button";
import { showProblem } from "./show-problem";
import { useChanges } from "./use-changes";

type Look = VariantProps<typeof buttonVariants>;

type FormProps = {
  entity: string;
  /** No id: this adds a new one. */
  id: string | null;
  groups: FieldGroup[];
  values?: Record<string, unknown>;
  /** Saved with a new row, not shown (the parent it belongs to). */
  fixed?: Record<string, PatchValue>;
  /** Where to go after adding; ":id" becomes the new id. */
  goTo?: string;
  later?: boolean;
  /** Draws what is being made as people will see it, above the boxes. */
  preview?: Preview;
};

/**
 * One form for everything the panel can edit. It is described as data (core/fields.ts), saves
 * only the boxes that changed, and marks the one the database refused.
 */
export function EntityForm({
  entity,
  id,
  groups,
  values = {},
  fixed,
  goTo,
  later = true,
  preview,
  onDone,
}: FormProps & { onDone: () => void }) {
  const t = useTranslations("admin");
  const router = useRouter();
  const { run, plan, pending } = useChanges();
  const specs = useMemo(() => groups.flatMap((group) => group.fields), [groups]);
  const [start] = useState<Record<string, FieldInput>>(() =>
    Object.fromEntries(specs.map((spec) => [spec.name, inputOf(spec, values)])),
  );
  const [now, setNow] = useState(start);
  const [problems, setProblems] = useState<Record<string, FieldProblem | "refused">>({});
  const form = useRef<HTMLFormElement>(null);
  const isNew = id === null;
  const dirty = changedFields(specs, start, now).length > 0;

  const check = () => {
    const built = buildPatch(specs, start, now, isNew);
    setProblems(built.problems);
    if (Object.keys(built.problems).length === 0) return { ...fixed, ...built.patch };
    showProblem(form.current);
    return null;
  };

  const change = (patch: Record<string, PatchValue>) => ({
    kind: "entity" as const,
    target: { entity, id },
    patch,
  });

  const save = async () => {
    const patch = check();
    if (!patch) return;
    const answer = await run([change(patch)], isNew ? t("saved.added") : undefined);
    if (answer.ok) {
      onDone();
      if (isNew && goTo && answer.id) router.push(goTo.replace(":id", answer.id));
    } else if (answer.field && specs.some((spec) => spec.name === answer.field)) {
      setProblems({ [answer.field]: "refused" });
      showProblem(form.current);
    }
  };

  const problemText = (spec: FieldSpec) => {
    const problem = problems[spec.name];
    if (!problem) return null;
    return t(`form.problems.${problem}`, limitsOf(spec));
  };

  return (
    <form
      ref={form}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <SheetBody className="flex flex-col gap-7">
        {preview ? <FormPreview kind={preview} now={now} /> : null}
        {groups.map((group, index) => (
          <fieldset key={group.title ?? index} className="grid min-w-0 grid-cols-1 gap-4">
            {group.title ? (
              <legend className="float-start mb-1 w-full">
                <span className="block font-heading text-lg font-semibold text-ink">
                  {group.title}
                </span>
                {group.hint ? <span className="block text-sm text-muted">{group.hint}</span> : null}
              </legend>
            ) : null}
            <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              {group.fields
                .filter((spec) => isAsked(spec, now))
                .map((spec) => (
                  <Field
                    key={spec.name}
                    spec={spec}
                    value={now[spec.name] ?? ""}
                    problem={problemText(spec)}
                    disabled={pending}
                    others={now}
                    onChange={(value) => {
                      setNow((current) => ({ ...current, [spec.name]: value }));
                      setProblems(({ [spec.name]: _fixed, ...rest }) => rest);
                    }}
                  />
                ))}
            </div>
          </fieldset>
        ))}
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3">
        {!isNew && later ? (
          <LaterButton
            disabled={!dirty || pending}
            onPick={async (at) => {
              const patch = check();
              if (patch && (await plan([change(patch)], at))) onDone();
            }}
          />
        ) : null}
        <Button type="submit" disabled={!dirty && !isNew} loading={pending} className="min-w-32">
          {isNew ? t("form.add") : t("form.save")}
        </Button>
      </div>
    </form>
  );
}

/** A button that opens the form in a panel at the side (from the bottom on a phone). */
export function EditSheet({
  title,
  hint,
  children,
  defaultOpen = false,
  variant = "secondary",
  size = "sm",
  className,
  ...form
}: FormProps & {
  title: string;
  hint?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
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
            <SheetTitle>{title}</SheetTitle>
            {hint ? <p className="text-sm text-muted">{hint}</p> : null}
          </SheetHeader>
          <EntityForm {...form} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
