"use client";

import { RotateCw, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { DoneResult } from "../core/types";
import { useChanges } from "../ui/use-changes";
import { decideDeletion, finishDeletion } from "./actions";

/** Delete the account, say no, or note that someone is on it. */
export function DeletionButtons({
  id,
  name,
  reviewing,
  held,
}: {
  id: string;
  name: string;
  reviewing: boolean;
  /** Something has to be settled first, so deleting is not offered yet. */
  held: boolean;
}) {
  const t = useTranslations("admin");
  const common = useTranslations("common");
  const { explain } = useChanges();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<"completed" | "rejected" | null>(null);
  const [notes, setNotes] = useState("");
  const [missing, setMissing] = useState(false);
  const field = useId();

  const ask = (next: "completed" | "rejected" | null) => {
    setMissing(false);
    setAsking(next);
  };

  const send = (status: "in_review" | "completed" | "rejected") => {
    if (status === "rejected" && notes.trim().length < 3) {
      setMissing(true);
      return;
    }
    start(async () => {
      const answer: DoneResult = await decideDeletion({ id, status, notes }).catch(() => ({
        ok: false,
        error: "generic",
        field: null,
      }));
      if (!answer.ok) {
        toast.error(explain(answer.error));
        return;
      }
      toast.success(t(`users.leaving.done.${status}`));
      setAsking(null);
      setNotes("");
    });
  };

  return (
    <div className="flex flex-wrap justify-end gap-2 max-sm:*:grow">
      {reviewing ? null : (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => send("in_review")}>
          {t("users.leaving.review")}
        </Button>
      )}
      <Button variant="secondary" size="sm" disabled={pending} onClick={() => ask("rejected")}>
        <X aria-hidden strokeWidth={1.75} />
        {t("users.leaving.refuse")}
      </Button>
      <Button
        variant="danger-soft"
        size="sm"
        disabled={pending || held}
        onClick={() => ask("completed")}
      >
        <Trash2 aria-hidden strokeWidth={1.75} />
        {t("users.leaving.delete")}
      </Button>
      <Dialog open={asking !== null} onOpenChange={(open) => (open ? null : ask(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {asking === "rejected"
                ? t("users.leaving.refuseTitle", { name })
                : t("users.leaving.deleteTitle", { name })}
            </DialogTitle>
            <DialogDescription>
              {asking === "rejected"
                ? t("users.leaving.refuseBody")
                : t("users.leaving.deleteBody")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={field} className="text-base font-semibold text-ink">
              {asking === "rejected" ? t("reason.label") : t("users.leaving.notes")}
            </label>
            <Textarea
              id={field}
              dir="auto"
              rows={2}
              maxLength={500}
              value={notes}
              aria-invalid={missing}
              onChange={(event) => {
                setNotes(event.target.value);
                setMissing(false);
              }}
            />
            {missing ? (
              <p role="alert" className="text-sm text-danger-ink">
                {t("errors.reason_required")}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => ask(null)}>
              {common("cancel")}
            </Button>
            <Button
              variant={asking === "rejected" ? "primary" : "danger"}
              loading={pending}
              onClick={() => asking && send(asking)}
            >
              {asking === "rejected" ? t("users.leaving.refuse") : t("users.leaving.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The request says done, but the account is still there: remove it now. */
export function FinishButton({ id }: { id: string }) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="danger-soft"
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const answer: DoneResult = await finishDeletion(id).catch(() => ({
            ok: false,
            error: "generic",
            field: null,
          }));
          if (answer.ok) toast.success(t("users.leaving.done.completed"));
          else toast.error(explain(answer.error));
        })
      }
    >
      <RotateCw aria-hidden strokeWidth={1.75} />
      {t("users.leaving.finish")}
    </Button>
  );
}
