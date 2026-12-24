"use client";

import {
  CalendarClock,
  Hourglass,
  KeyRound,
  type LucideIcon,
  MonitorSmartphone,
  ShieldX,
  TimerOff,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/features/auth/components/password-input";
import { useSignOut } from "@/features/auth/use-sign-out";
import { haptic } from "@/lib/haptics";
import { checkPassword, unlockPanel } from "./actions";
import { ChoosePin, Heading, Problem } from "./choose-pin";
import { askLock } from "./client";
import { PinPad } from "./pin-pad";
import { LOCK_PATH, type LockAnswer, type LockState, lockWait } from "./state";
import { useTryWords } from "./try-words";

type Person = { name: string; avatarUrl: string | null };

/** The door of the control panel: the password when it is old, then the PIN. */
export function LockScreen({
  state: initial,
  person,
  next,
}: {
  state: LockState;
  person: Person;
  next: string;
}) {
  const t = useTranslations("admin.lock");
  const { signOut, signingOut } = useSignOut();
  const [state, setState] = useState<LockState>(initial);
  /** The way back in for someone who forgot: password, paper code, new PIN. */
  const [forgot, setForgot] = useState<"no" | "password" | "code">("no");
  /** The right PIN on a device an owner has to say yes to (or has shut out). */
  const [device, setDevice] = useState<{ pin: string; refused: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);

  // A real page load: the browser starts the panel afresh, with nothing from before the lock.
  const enter = useCallback(() => {
    setLeaving(true);
    window.location.replace(next);
  }, [next]);

  // Opened meanwhile in another tab: straight on. Only asked once, when the screen comes up.
  const wasOpen = useRef(initial.step === "open");
  useEffect(() => {
    if (wasOpen.current) enter();
  }, [enter]);

  const take = useCallback(
    (answer: LockAnswer, pin = "") => {
      setState(answer);
      if (answer.error === "device_waiting" || answer.error === "device_refused") {
        setDevice({ pin, refused: answer.error === "device_refused" });
      } else if (answer.step === "open") {
        enter();
      }
    },
    [enter],
  );

  const look = useCallback(async () => {
    const now = await askLock("admin_lock");
    if (now?.step === "open") enter();
    else if (now) setState(now);
  }, [enter]);

  // The panel sent this tab here without loading a page: load it, so nothing of it stays in memory.
  useEffect(() => {
    const [loaded] = performance.getEntriesByType("navigation");
    if (loaded && !new URL(loaded.name).pathname.endsWith(LOCK_PATH)) window.location.reload();
  }, []);

  const wait = lockWait(state, state.locked_until);
  useEffect(() => {
    if (state.step !== "too_many") return;
    const timer = setTimeout(() => void look(), wait + 1000);
    return () => clearTimeout(timer);
  }, [state.step, wait, look]);

  // While an owner decides about this device, ask again now and then.
  useEffect(() => {
    if (!device || device.refused || !device.pin) return;
    const timer = setInterval(() => {
      void unlockPanel(device.pin)
        .then((answer) => (answer ? take(answer, device.pin) : null))
        .catch(() => null);
    }, 15_000);
    return () => clearInterval(timer);
  }, [device, take]);

  const content = (): ReactNode => {
    if (device) {
      return device.refused ? (
        <Note icon={ShieldX} title={t("refusedTitle")} body={t("refusedBody")} danger />
      ) : (
        <Note icon={MonitorSmartphone} title={t("waitingTitle")} body={t("waitingBody")}>
          <Button
            block
            variant="secondary"
            onClick={() => {
              setDevice(null);
              void look();
            }}
          >
            {t("check")}
          </Button>
        </Note>
      );
    }
    switch (state.step) {
      case "ended":
        return <Note icon={TimerOff} title={t("endedTitle")} body={t("endedBody")} />;
      case "too_many": {
        const minutes = Math.ceil(wait / 60_000);
        const time =
          minutes > 90
            ? t("hours", { count: Math.ceil(minutes / 60) })
            : t("minutes", { count: minutes });
        return (
          <Note
            icon={Hourglass}
            title={t("tooManyTitle")}
            body={t("tooManyBody", { time })}
            danger
          />
        );
      }
      case "hours":
        return (
          <Note
            icon={CalendarClock}
            title={t("hoursTitle")}
            body={t("hoursBody", { time: state.hours_from ?? "" })}
          />
        );
      case "no_password":
        return <Note icon={KeyRound} title={t("noPasswordTitle")} body={t("noPasswordBody")} />;
      case "password":
        return (
          <PasswordStep
            hint={
              state.has_pin
                ? t("passwordHint", { hours: state.password_hours })
                : t("passwordHintNew")
            }
            onAnswer={take}
          />
        );
      case "new_pin":
        return <ChoosePin proof="none" onDone={take} onRefused={take} />;
      default:
    }
    if (forgot === "password") {
      return (
        <PasswordStep
          hint={t("passwordHintForgot")}
          onAnswer={(answer) => {
            take(answer);
            if (answer.ok) setForgot("code");
          }}
        />
      );
    }
    if (forgot === "code") {
      return (
        <div className="flex w-full flex-col gap-4">
          <ChoosePin
            proof="code"
            onDone={take}
            onRefused={(answer) => {
              take(answer);
              setForgot("no");
            }}
          />
          <p className="text-center text-sm text-pretty text-muted">{t("forgotNoPaper")}</p>
        </div>
      );
    }
    return <PinStep onAnswer={take} opening={leaving} />;
  };

  const plain = !device && state.step === "pin";
  return (
    <div className="glass-panel flex w-full max-w-md animate-rise flex-col items-center gap-6 rounded-2xl px-5 py-6 sm:px-8">
      <div className="flex max-w-full items-center gap-3">
        <Avatar className="size-11">
          {person.avatarUrl ? <AvatarImage src={person.avatarUrl} alt="" /> : null}
          <AvatarFallback name={person.name} aria-hidden />
        </Avatar>
        <p dir="auto" className="min-w-0 truncate match-parent text-base font-semibold text-ink">
          {t("hello", { name: person.name })}
        </p>
      </div>
      {content()}
      <div className="flex w-full items-center justify-between gap-2 border-t border-glass-line pt-4">
        <Button variant="ghost" size="sm" loading={signingOut} onClick={signOut}>
          {t("signOut")}
        </Button>
        {plain && !leaving ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setForgot(forgot === "no" ? "password" : "no")}
          >
            {forgot === "no" ? t("forgot") : t("back")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PinStep({
  onAnswer,
  opening,
}: {
  onAnswer: (answer: LockAnswer, pin: string) => void;
  opening: boolean;
}) {
  const t = useTranslations("admin.lock");
  const words = useTryWords();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (typed: string) => {
    setBusy(true);
    const answer = await unlockPanel(typed).catch(() => null);
    setBusy(false);
    if (answer?.ok) {
      haptic("success");
      onAnswer(answer, typed);
      return;
    }
    haptic("warning");
    setPin("");
    if (answer && answer.error !== "wrong_pin") onAnswer(answer, typed);
    else setProblem(words(answer));
  };

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <Heading title={t("enterPin")} hint={t("enterPinHint")} />
      <PinPad
        label={t("enterPin")}
        value={pin}
        onChange={(next) => {
          setPin(next);
          if (next.length > 0) setProblem(null);
        }}
        onFull={(typed) => void send(typed)}
        busy={busy || opening}
        wrong={problem !== null}
      />
      <Problem text={problem} />
    </div>
  );
}

function PasswordStep({
  hint,
  onAnswer,
}: {
  hint: string;
  onAnswer: (answer: LockAnswer) => void;
}) {
  const t = useTranslations("admin.lock");
  const words = useTryWords();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    const answer = await checkPassword(password).catch(() => null);
    setBusy(false);
    if (answer && answer.error !== "wrong_password") {
      onAnswer(answer);
      return;
    }
    haptic("warning");
    setProblem(words(answer));
  };

  return (
    // POST: a press before the page is ready must not put the password in the address.
    <form
      method="post"
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex w-full flex-col gap-5"
    >
      <Heading title={t("passwordTitle")} hint={hint} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="panel-password" className="text-sm font-semibold text-ink">
          {t("password")}
        </label>
        <PasswordInput
          id="panel-password"
          name="password"
          autoFocus
          autoComplete="current-password"
          maxLength={72}
          value={password}
          aria-invalid={problem !== null}
          onChange={(event) => {
            setPassword(event.target.value);
            setProblem(null);
          }}
        />
        <Problem text={problem} />
      </div>
      <Button type="submit" block loading={busy}>
        {t("goOn")}
      </Button>
    </form>
  );
}

function Note({
  icon: Icon,
  title,
  body,
  danger = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  danger?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <span
        className={
          danger
            ? "flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger-ink"
            : "flex size-14 items-center justify-center rounded-full bg-awning-soft text-awning-ink"
        }
      >
        <Icon aria-hidden className="size-7" strokeWidth={1.75} />
      </span>
      <Heading title={title} hint={body} />
      {children}
    </div>
  );
}
