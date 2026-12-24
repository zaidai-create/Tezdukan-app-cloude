"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { weekdays } from "@/features/storefront/hours";
import {
  type HoursMode,
  modeOf,
  readDay,
  setDay,
  type Slot,
  usualSlot,
  weekOf,
} from "../core/hours";
import type { FieldProps } from "./fields";
import { SegmentChoice } from "./segments";

const MOST_SLOTS = 3;

/**
 * When a dukan is open: always, the same hours every day, or day by day. A second time is for
 * dukans that close in the afternoon or for Juma.
 */
export function HoursBox({ spec, id, value, onChange, disabled }: FieldProps<"hours">) {
  const t = useTranslations("admin.form.hours");
  const days = useTranslations("storefront.hours.days");
  const lines = Array.isArray(value) ? value : [];
  const [mode, setMode] = useState<HoursMode>(() => modeOf(lines));

  const choose = (next: HoursMode) => {
    setMode(next);
    if (next === "always") return onChange([]);
    const first = lines.map(readDay).find((slots) => slots.length > 0) ?? [usualSlot];
    if (next === "same" || lines.length === 0) onChange(weekOf(first));
  };

  return (
    <div id={id} role="group" aria-label={spec.label} className="grid grid-cols-1 gap-3">
      <SegmentChoice
        label={spec.label}
        value={mode}
        onChange={choose}
        disabled={disabled}
        options={[
          { value: "always", label: t("always") },
          { value: "same", label: t("same") },
          { value: "each", label: t("each") },
        ]}
      />
      {mode === "same" ? (
        <Slots
          name={t("same")}
          slots={readDay(lines[0])}
          onChange={(slots) => onChange(weekOf(slots))}
          disabled={disabled}
        />
      ) : null}
      {mode === "each" ? (
        <ul className="flex flex-col divide-y divide-border">
          {weekdays.map((day, index) => {
            const slots = readDay(lines[index]);
            const open = slots.length > 0;
            const name = days(day);
            return (
              <li key={day} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5">
                <span className="flex h-12 w-full items-center gap-3 sm:w-36">
                  <Switch
                    aria-label={t("openOn", { day: name })}
                    checked={open}
                    disabled={disabled}
                    onCheckedChange={(on) => onChange(setDay(lines, day, on ? [usualSlot] : []))}
                  />
                  <span className="text-base font-semibold text-ink">{name}</span>
                  {open ? null : (
                    <span className="text-sm text-muted sm:hidden">{t("closed")}</span>
                  )}
                </span>
                {open ? (
                  <Slots
                    name={name}
                    slots={slots}
                    onChange={(next) => onChange(setDay(lines, day, next))}
                    disabled={disabled}
                  />
                ) : (
                  <span className="hidden h-12 items-center text-base text-muted sm:flex">
                    {t("closed")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function Slots({
  name,
  slots,
  onChange,
  disabled,
}: {
  name: string;
  slots: Slot[];
  onChange: (slots: Slot[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("admin.form.hours");
  const change = (at: number, part: Partial<Slot>) =>
    onChange(slots.map((slot, index) => (index === at ? { ...slot, ...part } : slot)));
  return (
    <div className="grid min-w-0 flex-1 grid-cols-1 gap-2">
      {slots.map((slot, index) => (
        <div key={index} dir="ltr" className="flex items-center gap-1.5">
          <Input
            type="time"
            aria-label={`${name}: ${t("opens")}`}
            value={slot.open}
            disabled={disabled}
            className="num min-w-0 flex-1 px-2.5"
            onChange={(event) => change(index, { open: event.target.value })}
          />
          <span aria-hidden className="text-muted">
            –
          </span>
          <Input
            type="time"
            aria-label={`${name}: ${t("closes")}`}
            value={slot.close}
            disabled={disabled}
            className="num min-w-0 flex-1 px-2.5"
            onChange={(event) => change(index, { close: event.target.value })}
          />
          {index > 0 ? (
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={`${name}: ${t("remove")}`}
              onClick={() => onChange(slots.filter((_, at) => at !== index))}
            >
              <X aria-hidden strokeWidth={1.75} />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={disabled || slots.length >= MOST_SLOTS}
              aria-label={`${name}: ${t("again")}`}
              title={t("again")}
              onClick={() => onChange([...slots, { open: "", close: "" }])}
            >
              <Plus aria-hidden strokeWidth={1.75} />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
