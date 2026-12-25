"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { makeChanges, planChanges, undoChanges } from "../core/changes";
import type { AdminErrorKey, Change, ChangesResult } from "../core/types";
import { usePin } from "../lock/pin-gate";

/** Settings that ask for the PIN. Known here only so it is asked before the first change goes. */
const guarded = (change: Change) =>
  change.kind === "setting" && ["money", "security"].includes(change.target.key ?? "");

/**
 * Makes changes and says what happened: "Saved" with an Undo, or the reason it did not work.
 * Every button, switch and form of the panel goes through this one hook. What the database wants
 * a PIN for asks for it on the way.
 */
export function useChanges() {
  const t = useTranslations("admin");
  const [pending, setPending] = useState(false);
  const { ensurePin, withPin } = usePin();

  const explain = useCallback((error: AdminErrorKey) => t(`errors.${error}`), [t]);

  const undo = useCallback(
    async (ids: string[]) => {
      const answer = await withPin(() => undoChanges(ids).catch(() => null));
      if (answer?.ok) toast.success(t("saved.undone"));
      else toast.error(explain(answer?.error ?? "generic"));
      return answer?.ok === true;
    },
    [explain, t, withPin],
  );

  const run = useCallback(
    async (changes: Change[], done?: string): Promise<ChangesResult> => {
      if (changes.some(guarded) && !(await ensurePin())) {
        return { ok: false, error: "pin_needed", field: null, undo: [] };
      }
      setPending(true);
      const answer = await withPin(() =>
        makeChanges(changes).catch((): ChangesResult => ({
          ok: false,
          error: "generic",
          field: null,
          undo: [],
        })),
      );
      setPending(false);
      if (answer.ok) {
        toast.success(
          done ?? t("saved.done"),
          answer.undo.length > 0
            ? {
                duration: 8000,
                action: { label: t("saved.undo"), onClick: () => void undo(answer.undo) },
              }
            : undefined,
        );
      } else {
        toast.error(explain(answer.error));
      }
      return answer;
    },
    [ensurePin, explain, t, undo, withPin],
  );

  const plan = useCallback(
    async (changes: Change[], at: string): Promise<boolean> => {
      setPending(true);
      const answer = await withPin(() => planChanges(changes, at).catch(() => null));
      setPending(false);
      if (answer?.ok) toast.success(t("saved.planned"));
      else toast.error(explain(answer?.error ?? "generic"));
      return answer?.ok === true;
    },
    [explain, t, withPin],
  );

  return { run, plan, undo, pending, explain, withPin };
}
