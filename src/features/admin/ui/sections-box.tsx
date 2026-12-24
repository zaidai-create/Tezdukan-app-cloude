"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { useTranslations } from "next-intl";
import { Switch } from "@/components/ui/switch";
import type { FieldInput, FieldSpec } from "../core/fields";

type Spec = Extract<FieldSpec, { kind: "sections" }>;

const idOf = (part: string) => part.replace(/^-/, "");

/**
 * The parts of a screen in the order people see them. Drag by the handle, or use the arrows;
 * the switch hides a part without losing its place.
 */
export function SectionsBox({
  spec,
  value,
  onChange,
  disabled,
}: {
  spec: Spec;
  value: FieldInput;
  onChange: (value: FieldInput) => void;
  disabled?: boolean;
}) {
  const parts = Array.isArray(value) ? value : [];
  const move = (from: number, to: number) => {
    const next = [...parts];
    const [part] = next.splice(from, 1);
    if (part === undefined) return;
    next.splice(to, 0, part);
    onChange(next);
  };
  return (
    <Reorder.Group
      axis="y"
      as="ol"
      values={parts.map(idOf)}
      onReorder={(ids: string[]) =>
        onChange(ids.map((id) => parts.find((part) => idOf(part) === id) ?? id))
      }
      className="flex flex-col divide-y divide-glass-line"
    >
      {parts.map((part, index) => (
        <Part
          key={idOf(part)}
          id={idOf(part)}
          label={spec.options.find((option) => option.value === idOf(part))?.label ?? idOf(part)}
          hint={spec.options.find((option) => option.value === idOf(part))?.hint}
          on={!part.startsWith("-")}
          disabled={disabled}
          onUp={index > 0 ? () => move(index, index - 1) : null}
          onDown={index < parts.length - 1 ? () => move(index, index + 1) : null}
          onToggle={(on) =>
            onChange(parts.map((item) => (item === part ? `${on ? "" : "-"}${idOf(part)}` : item)))
          }
        />
      ))}
    </Reorder.Group>
  );
}

function Part({
  id,
  label,
  hint,
  on,
  disabled,
  onUp,
  onDown,
  onToggle,
}: {
  id: string;
  label: string;
  hint?: string;
  on: boolean;
  disabled?: boolean;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onToggle: (on: boolean) => void;
}) {
  const t = useTranslations("admin.form");
  const drag = useDragControls();
  const arrow =
    "flex size-10 items-center justify-center rounded-full text-muted transition-colors hover:bg-glass-hover hover:text-ink disabled:opacity-30";
  return (
    <Reorder.Item
      value={id}
      dragListener={false}
      dragControls={drag}
      whileDrag={{ scale: 1.01 }}
      className="relative flex min-h-14 items-center gap-2 px-3 py-1.5 lg:px-4"
    >
      <span
        aria-hidden
        onPointerDown={(event) => {
          if (!disabled) drag.start(event);
        }}
        className={cn(
          "flex size-10 shrink-0 cursor-grab touch-none items-center justify-center text-muted active:cursor-grabbing",
          disabled && "pointer-events-none opacity-40",
        )}
      >
        <GripVertical className="size-5" strokeWidth={1.75} />
      </span>
      <label htmlFor={`part-${id}`} className="min-w-0 flex-1 cursor-pointer">
        <span
          className={cn(
            "block truncate text-base font-semibold",
            on ? "text-ink" : "text-muted line-through decoration-1",
          )}
        >
          {label}
        </span>
        {hint ? <span className="block truncate text-sm text-muted">{hint}</span> : null}
      </label>
      <span className="flex shrink-0 items-center">
        <button
          type="button"
          aria-label={t("moveUp", { name: label })}
          disabled={disabled || !onUp}
          onClick={() => onUp?.()}
          className={arrow}
        >
          <ArrowUp aria-hidden className="size-[18px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          aria-label={t("moveDown", { name: label })}
          disabled={disabled || !onDown}
          onClick={() => onDown?.()}
          className={arrow}
        >
          <ArrowDown aria-hidden className="size-[18px]" strokeWidth={1.75} />
        </button>
      </span>
      <Switch
        id={`part-${id}`}
        aria-label={label}
        checked={on}
        disabled={disabled}
        onCheckedChange={onToggle}
      />
    </Reorder.Item>
  );
}
