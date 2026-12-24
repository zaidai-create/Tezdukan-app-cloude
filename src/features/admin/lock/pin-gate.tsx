"use client";

import { LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { haptic } from "@/lib/haptics";
import { unlockPanel } from "./actions";
import { askLock, leavePanel } from "./client";
import { PinPad } from "./pin-pad";
import { useTryWords } from "./try-words";

type Refusable = { ok: boolean; error?: string };
type PinGate = {
  /** True once the PIN was typed in the last few minutes; asks for it if it was not. */
  ensurePin: () => Promise<boolean>;
  /** Runs something the database may answer with "the PIN first", asks for it and runs it again. */
  withPin: <T extends Refusable | null>(run: () => Promise<T>) => Promise<T>;
};

const Gate = createContext<PinGate>({
  ensurePin: async () => true,
  withPin: (run) => run(),
});
export const usePin = () => useContext(Gate);

/** Asks for the PIN again before a file, money, a password or a change of the team. */
export function PinGateProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("admin.lock");
  const words = useTryWords();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    setOpen(false);
    setPin("");
    setProblem(null);
    waiting.current?.(ok);
    waiting.current = null;
  }, []);

  const ask = useCallback(() => {
    waiting.current?.(false);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      waiting.current = resolve;
    });
  }, []);

  const gate = useMemo<PinGate>(
    () => ({
      ensurePin: async () => {
        const state = await askLock("admin_lock");
        if (state && state.step !== "open") {
          await leavePanel();
          return false;
        }
        return state?.fresh ? true : ask();
      },
      withPin: async (run) => {
        const first = await run();
        if (first?.ok !== false) return first;
        if (first.error === "panel_locked") void leavePanel();
        if (first.error !== "pin_needed" || !(await ask())) return first;
        return run();
      },
    }),
    [ask],
  );

  const send = async (typed: string) => {
    setBusy(true);
    setProblem(null);
    const answer = await unlockPanel(typed).catch(() => null);
    setBusy(false);
    setPin("");
    if (answer?.ok) {
      finish(true);
      return;
    }
    haptic("warning");
    if (answer && answer.step !== "open") {
      finish(false);
      await leavePanel();
      return;
    }
    setProblem(words(answer));
  };

  return (
    <Gate.Provider value={gate}>
      {children}
      <Dialog open={open} onOpenChange={(next) => (next ? null : finish(false))}>
        <DialogContent data-admin-sheet="" className="max-w-sm">
          <DialogHeader className="text-center sm:text-center">
            <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
              <LockKeyhole aria-hidden className="size-6" strokeWidth={1.75} />
            </span>
            <DialogTitle>{t("againTitle")}</DialogTitle>
            <DialogDescription>{t("againHint")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            <PinPad
              label={t("enterPin")}
              value={pin}
              onChange={(next) => {
                setPin(next);
                if (next.length > 0) setProblem(null);
              }}
              onFull={(typed) => void send(typed)}
              busy={busy}
              wrong={problem !== null}
            />
            <p role="alert" className="min-h-5 text-center text-sm font-semibold text-danger-ink">
              {problem}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </Gate.Provider>
  );
}
