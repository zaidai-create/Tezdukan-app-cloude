"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { makeChanges, planChanges, undoChanges } from "../core/changes";
import type { AdminErrorKey, Change, ChangesResult } from "../core/types";

/**
 * Makes changes and says what happened: "Saved" with an Undo, or the reason it did not work.
 * Every button, switch and form of the panel goes through this one hook.
 */
export function useChanges() {
  const t = useTranslations("admin");
  const [pending, setPending] = useState(false);

  const explain = useCallback((error: AdminErrorKey) => t(`errors.${error}`), [t]);

  const undo = useCallback(
    async (ids: string[]) => {
      const answer = await undoChanges(ids).catch(() => null);
      if (answer?.ok) toast.success(t("saved.undone"));
      else toast.error(explain(answer?.error ?? "generic"));
      return answer?.ok === true;
    },
    [explain, t],
  );

  const run = useCallback(
    async (changes: Change[], done?: string): Promise<ChangesResult> => {
      setPending(true);
      const answer = await makeChanges(changes).catch((): ChangesResult => ({
        ok: false,
        error: "generic",
        field: null,
        undo: [],
      }));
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
    [explain, t, undo],
  );

  const plan = useCallback(
    async (changes: Change[], at: string): Promise<boolean> => {
      setPending(true);
      const answer = await planChanges(changes, at).catch(() => null);
      setPending(false);
      if (answer?.ok) toast.success(t("saved.planned"));
      else toast.error(explain(answer?.error ?? "generic"));
      return answer?.ok === true;
    },
    [explain, t],
  );

  return { run, plan, undo, pending, explain };
}
