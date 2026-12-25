"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { SpeedLines } from "@/components/brand/speed-lines";

/** How long the mic has been open, as 0:07. Mounted only while listening, so it starts at 0. */
function ListeningClock() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="num text-base font-semibold text-muted" aria-hidden>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </p>
  );
}

/**
 * The voice screen: a breathing orb with the speed lines in it, what has been heard so far,
 * and two big round buttons. Nothing else competes with it while the mic is open.
 */
export function VoiceScreen({
  working,
  transcript,
  note,
  onCancel,
  onDone,
}: {
  working: boolean;
  transcript: string;
  /** A line under what was heard. */
  note?: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("munshi");
  return (
    <div className="flex h-full flex-col items-center justify-between gap-6 pt-4 pb-2 text-center">
      <div className="flex flex-col items-center gap-1" aria-live="polite">
        <p className="font-heading text-2xl font-bold text-ink">
          {working ? t("transcribing") : t("listening")}
        </p>
        {working ? null : <ListeningClock />}
      </div>

      <div className="relative flex size-56 items-center justify-center">
        <span
          aria-hidden
          className="absolute inset-0 animate-breathe rounded-full bg-mint-soft motion-reduce:animate-none"
        />
        <span
          aria-hidden
          className="absolute inset-7 animate-breathe rounded-full bg-mint/35 [animation-delay:300ms] motion-reduce:animate-none"
        />
        <span className="sheen relative flex size-28 items-center justify-center rounded-full bg-action text-on-action shadow-glow inset-shadow-edge">
          <SpeedLines animated tone="on-action" className="w-12" />
        </span>
      </div>

      <p className="min-h-16 max-w-xs text-lg leading-snug text-ink" dir="auto">
        {transcript || (working ? "" : t("speakNow"))}
      </p>
      {note ? <p className="max-w-xs text-sm text-pretty text-muted">{note}</p> : null}

      <div className="flex w-full items-start justify-center gap-12">
        <button
          type="button"
          onClick={onCancel}
          className="flex flex-col items-center gap-1.5 text-sm font-semibold text-ink"
        >
          <span className="flex size-16 items-center justify-center rounded-full border border-border bg-surface shadow-card transition-transform duration-150 ease-out active:scale-95">
            <X aria-hidden className="size-7" strokeWidth={1.75} />
          </span>
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={working}
          className="flex flex-col items-center gap-1.5 text-sm font-semibold text-ink disabled:opacity-60"
        >
          <span className="sheen flex size-16 items-center justify-center rounded-full bg-action text-on-action shadow-glow inset-shadow-edge transition-transform duration-150 ease-out active:scale-95">
            <Check aria-hidden className="size-7" strokeWidth={2.25} />
          </span>
          {t("done")}
        </button>
      </div>
    </div>
  );
}
