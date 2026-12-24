"use client";

import { cn } from "cn";
import { Delete } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { haptic } from "@/lib/haptics";

const LENGTH = 4;
const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

const keyClass = cn(
  "glass-chip flex size-16 items-center justify-center rounded-full font-heading text-2xl font-semibold text-ink",
  "transition-[background-color,transform] duration-150 ease-out outline-none hover:bg-glass-hover active:scale-95",
  "focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
);

/**
 * Four dots and a number pad, like the lock of a phone. The keys of a computer work too. There is
 * no text box, so no browser offers to remember the PIN.
 */
export function PinPad({
  label,
  value,
  onChange,
  onFull,
  busy = false,
  wrong = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called with the four digits as soon as they are there. */
  onFull: (pin: string) => void;
  busy?: boolean;
  /** The last try was wrong: the dots shake and turn red until the next digit. */
  wrong?: boolean;
}) {
  const t = useTranslations("admin.lock");

  const press = (key: string) => {
    if (busy) return;
    if (key === "back") {
      onChange(value.slice(0, -1));
      return;
    }
    if (value.length >= LENGTH) return;
    haptic();
    const next = value + key;
    onChange(next);
    if (next.length === LENGTH) onFull(next);
  };

  const latest = useRef(press);
  useEffect(() => {
    latest.current = press;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(event.key)) latest.current(event.key);
      else if (event.key === "Backspace") latest.current("back");
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div role="group" aria-label={label} className="flex flex-col items-center gap-6">
      <div className={cn("flex gap-4", wrong && "animate-shake")} aria-hidden>
        {Array.from({ length: LENGTH }, (_, index) => (
          <span
            key={index}
            className={cn(
              "size-4 rounded-full border-2 transition-colors duration-150",
              wrong
                ? "border-danger bg-danger"
                : index < value.length
                  ? "border-primary bg-primary"
                  : "border-border-strong",
              busy && "animate-pulse",
            )}
          />
        ))}
      </div>
      <p role="status" className="sr-only">
        {t("digits", { count: value.length })}
      </p>
      <div dir="ltr" className="grid grid-cols-3 gap-x-5 gap-y-3">
        {keys.map((key) => (
          <button key={key} type="button" className={keyClass} onClick={() => press(key)}>
            {key}
          </button>
        ))}
        <span />
        <button type="button" className={keyClass} onClick={() => press("0")}>
          {0}
        </button>
        <button
          type="button"
          className={cn(keyClass, "border-transparent bg-transparent shadow-none")}
          aria-label={t("erase")}
          onClick={() => press("back")}
        >
          <Delete aria-hidden className="size-6" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
