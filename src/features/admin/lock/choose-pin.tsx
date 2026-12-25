"use client";

import { Copy, FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { haptic } from "@/lib/haptics";
import { savePin } from "./actions";
import { PinPad } from "./pin-pad";
import { easyPin, type LockAnswer } from "./state";
import { useTryWords } from "./try-words";

type Part = "old" | "code" | "first" | "again";

/**
 * A new PIN: with nothing (the first one), with the old PIN, or with the paper code. Then the
 * next paper code, shown a single time. `onRefused` hears of answers this form cannot settle.
 */
export function ChoosePin({
  proof,
  onDone,
  onRefused,
}: {
  proof: "none" | "old" | "code";
  /** With the PIN, for a device that still waits for an owner and tries it again later. */
  onDone: (answer: LockAnswer, pin: string) => void;
  onRefused: (answer: LockAnswer) => void;
}) {
  const t = useTranslations("admin.lock");
  const words = useTryWords();
  const start: Part = proof === "none" ? "first" : proof;
  const [part, setPart] = useState<Part>(start);
  const [typed, setTyped] = useState("");
  const [old, setOld] = useState("");
  const [code, setCode] = useState("");
  const [first, setFirst] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<LockAnswer | null>(null);

  const go = (next: Part) => {
    setPart(next);
    setTyped("");
    setProblem(null);
  };
  const fail = (what: string, back: Part) => {
    haptic("warning");
    setPart(back);
    setTyped("");
    setProblem(what);
  };

  const save = async (pin: string) => {
    setBusy(true);
    const answer = await savePin({
      pin,
      old: proof === "old" ? old : undefined,
      code: proof === "code" ? code : undefined,
    }).catch(() => null);
    setBusy(false);
    if (answer?.ok && answer.code) {
      haptic("success");
      setSaved(answer);
    } else if (answer?.error === "wrong_pin" || answer?.error === "wrong_code") {
      fail(words(answer), start);
    } else if (!answer || answer.error === "weak_pin" || answer.error === "same_pin") {
      fail(words(answer), "first");
    } else {
      onRefused(answer);
    }
  };

  const full = (pin: string) => {
    if (part === "old") {
      setOld(pin);
      go("first");
    } else if (part === "first" && easyPin(pin)) {
      fail(t("errors.weak_pin"), "first");
    } else if (part === "first") {
      setFirst(pin);
      go("again");
    } else if (pin === first) {
      void save(pin);
    } else {
      fail(t("errors.mismatch"), "first");
    }
  };

  if (saved?.code) return <PaperCode code={saved.code} onDone={() => onDone(saved, first)} />;

  if (part === "code") {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      if (code.replace(/[^a-z0-9]/gi, "").length === 12) go("first");
      else fail(t("errors.wrong_code"), "code");
    };
    return (
      <form onSubmit={submit} noValidate className="flex w-full flex-col gap-5">
        <Heading title={t("codeTitle")} hint={t("codeHint")} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="paper-code" className="text-sm font-semibold text-ink">
            {t("codeLabel")}
          </label>
          <Input
            id="paper-code"
            dir="ltr"
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            value={code}
            aria-invalid={problem !== null}
            onChange={(event) => {
              setCode(event.target.value.toUpperCase());
              setProblem(null);
            }}
            className="num text-center text-lg font-semibold tracking-widest"
          />
          <Problem text={problem} />
        </div>
        <Button type="submit" block>
          {t("goOn")}
        </Button>
      </form>
    );
  }

  const title = { old: t("oldTitle"), first: t("newTitle"), again: t("repeatTitle") }[part];
  const hint = { old: t("oldHint"), first: t("newHint"), again: t("repeatHint") }[part];
  return (
    <div className="flex w-full flex-col items-center gap-6">
      <Heading title={title} hint={hint} />
      <PinPad
        // A new pad for each part, so the dots start empty.
        key={part}
        label={title}
        value={typed}
        onChange={(next) => {
          setTyped(next);
          if (next.length > 0) setProblem(null);
        }}
        onFull={full}
        busy={busy}
        wrong={problem !== null}
      />
      <Problem text={problem} />
    </div>
  );
}

export function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5 text-center">
      <h1 className="font-heading text-2xl font-bold text-balance text-ink">{title}</h1>
      {hint ? <p className="text-base text-pretty text-muted">{hint}</p> : null}
    </div>
  );
}

/** One line that is always there, so nothing jumps when a problem appears. */
export function Problem({ text }: { text: string | null }) {
  return (
    <p role="alert" className="min-h-5 text-center text-sm font-semibold text-danger-ink">
      {text}
    </p>
  );
}

function PaperCode({ code, onDone }: { code: string; onDone: () => void }) {
  const t = useTranslations("admin.lock");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t("copied"));
    } catch {
      // It is on the screen: it can still be written down.
      haptic("warning");
    }
  };
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <span className="flex size-14 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
        <FileText aria-hidden className="size-7" strokeWidth={1.75} />
      </span>
      <Heading title={t("paperTitle")} hint={t("paperBody")} />
      <p
        dir="ltr"
        className="num w-full rounded-lg bg-primary-soft px-3 py-5 text-center text-xl font-bold tracking-widest whitespace-nowrap text-primary-strong select-all sm:text-2xl"
      >
        {code}
      </p>
      <div className="flex w-full flex-col gap-2">
        <Button block onClick={onDone}>
          {t("paperDone")}
        </Button>
        <Button block variant="ghost" onClick={() => void copy()}>
          <Copy aria-hidden strokeWidth={1.75} />
          {t("copy")}
        </Button>
      </div>
    </div>
  );
}
