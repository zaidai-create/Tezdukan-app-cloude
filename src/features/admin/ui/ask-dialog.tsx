"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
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

export type Ask = { title: string; body: string; confirm: string; danger?: boolean };

/**
 * Says what will happen before it does. With `reason` it also asks why: the people affected are
 * told, and the log keeps it. `onGo` answers whether it worked, which closes the dialog.
 */
export function AskDialog({
  open,
  onOpenChange,
  ask,
  reason = false,
  reasons,
  pending,
  onGo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ask: Ask;
  reason?: boolean;
  /** Ready-made reasons: one tap instead of typing. */
  reasons?: string[];
  pending: boolean;
  onGo: (why: string) => Promise<boolean>;
}) {
  const t = useTranslations("admin");
  const common = useTranslations("common");
  const [why, setWhy] = useState("");
  const [missing, setMissing] = useState(false);
  const field = useId();

  const go = async () => {
    if (reason && why.trim().length < 3) {
      setMissing(true);
      return;
    }
    if (!(await onGo(why.trim()))) return;
    onOpenChange(false);
    setWhy("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ask.title}</DialogTitle>
          <DialogDescription>{ask.body}</DialogDescription>
        </DialogHeader>
        {reason ? (
          <div className="grid grid-cols-1 gap-2">
            <label htmlFor={field} className="text-sm font-semibold text-ink">
              {t("reason.label")}
            </label>
            {reasons && reasons.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {reasons.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={why === option}
                    onClick={() => {
                      setWhy(option);
                      setMissing(false);
                    }}
                    className="min-h-10 rounded-full border border-border px-3.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary-strong"
                  >
                    {option}
                  </button>
                ))}
              </div>
            ) : null}
            <Textarea
              id={field}
              dir="auto"
              rows={2}
              maxLength={300}
              value={why}
              aria-invalid={missing}
              placeholder={t("reason.placeholder")}
              onChange={(event) => {
                setWhy(event.target.value);
                setMissing(false);
              }}
            />
            <p className={missing ? "text-sm text-danger-ink" : "text-sm text-muted"}>
              {missing ? t("errors.reason_required") : t("reason.hint")}
            </p>
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {common("cancel")}
          </Button>
          <Button
            variant={ask.danger ? "danger" : "primary"}
            loading={pending}
            onClick={() => void go()}
          >
            {ask.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
