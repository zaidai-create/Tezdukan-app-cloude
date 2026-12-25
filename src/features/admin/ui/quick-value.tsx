"use client";

import { cn } from "cn";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { type FieldSpec, toInput, toValue } from "../core/fields";
import { useChanges } from "./use-changes";

/**
 * A price or a count that is changed in the list itself, like a cell of a sheet: tap, type,
 * Enter. Leaving the box saves too, and the toast has Undo.
 */
export function QuickValue({
  entity,
  id,
  field,
  kind,
  label,
  value,
  decimals = 0,
  low = false,
  disabled = false,
  className,
}: {
  entity: string;
  id: string;
  field: string;
  kind: "rupees" | "number";
  /** Says whose value this is, for screen readers: "Price of Chai". */
  label: string;
  value: number | null;
  /** Digits after the point, for things sold by weight. */
  decimals?: number;
  /** Nothing left: the number is shown in red. */
  low?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("admin");
  const { run, pending } = useChanges();
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ from: number | null; to: number } | null>(null);
  const giveUp = useRef(false);
  const spec: FieldSpec =
    kind === "rupees"
      ? { kind, name: field, label, required: true }
      : { kind, name: field, label, required: true, min: 0, max: 1_000_000, decimals };
  // Until the page has read the new value, show what was typed.
  const shown = saved && saved.from === value ? saved.to : value;
  const text = String(toInput(spec, shown));

  const save = async () => {
    const typed = draft;
    if (typed === null) return;
    if (giveUp.current || typed.trim() === text) {
      giveUp.current = false;
      setDraft(null);
      return;
    }
    const answer = toValue(spec, typed);
    if (!answer.ok || typeof answer.value !== "number" || answer.value < 0) {
      toast.error(t("form.problems.number"));
      setDraft(null);
      return;
    }
    setSaved({ from: value, to: answer.value });
    setDraft(null);
    const done = await run([
      { kind: "entity", target: { entity, id }, patch: { [field]: answer.value } },
    ]);
    if (!done.ok) setSaved(null);
  };

  return (
    <span
      dir="ltr"
      className={cn(
        "glass-well relative z-10 inline-flex h-11 items-center rounded-md transition-shadow focus-within:ring-2 focus-within:ring-ring",
        pending && "opacity-60",
        className,
      )}
    >
      {kind === "rupees" ? (
        <span aria-hidden className="ps-2.5 text-sm text-muted">
          {t("form.rs")}
        </span>
      ) : null}
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? text}
        disabled={pending || disabled}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            giveUp.current = true;
            event.currentTarget.blur();
          }
        }}
        className={cn(
          "num h-full w-full min-w-0 bg-transparent px-2.5 text-end text-base font-semibold outline-none",
          low ? "text-danger-ink" : "text-ink",
        )}
      />
      {pending ? (
        <LoaderCircle
          aria-hidden
          className="absolute start-2 size-4 animate-spin text-muted"
          strokeWidth={1.75}
        />
      ) : null}
    </span>
  );
}
