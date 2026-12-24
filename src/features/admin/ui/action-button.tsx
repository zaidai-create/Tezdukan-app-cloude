"use client";

import type { VariantProps } from "class-variance-authority";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { Button, type buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import type { Change } from "../core/types";
import { useChanges } from "./use-changes";

type Look = VariantProps<typeof buttonVariants>;

/**
 * A button that changes something. With `ask` it first says what will happen; with `reason` it
 * also asks why (the people affected are told, and the log keeps it).
 */
export function ActionButton({
  change,
  children,
  ask,
  reason = false,
  reasons,
  done,
  goTo,
  variant = "secondary",
  size = "sm",
  block,
  disabled,
  className,
}: {
  change: Change;
  children: ReactNode;
  ask?: { title: string; body: string; confirm: string; danger?: boolean };
  reason?: boolean;
  /** Ready-made reasons: one tap instead of typing. */
  reasons?: string[];
  done?: string;
  goTo?: string;
  variant?: Look["variant"];
  size?: Look["size"];
  block?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("admin");
  const common = useTranslations("common");
  const router = useRouter();
  const { run, pending } = useChanges();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [missing, setMissing] = useState(false);
  const field = useId();

  const go = async () => {
    if (reason && why.trim().length < 3) {
      setMissing(true);
      return;
    }
    const answer = await run(
      [reason ? { ...change, patch: { ...change.patch, reason: why.trim() } } : change],
      done,
    );
    if (!answer.ok) return;
    setOpen(false);
    setWhy("");
    if (goTo) router.push(goTo);
  };

  return (
    <>
      <Button
        variant={variant}
        size={size}
        block={block}
        disabled={disabled}
        loading={!ask && pending}
        className={className}
        onClick={() => (ask ? setOpen(true) : void go())}
      >
        {children}
      </Button>
      {ask ? (
        <Dialog open={open} onOpenChange={setOpen}>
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
              <Button variant="secondary" onClick={() => setOpen(false)}>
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
      ) : null}
    </>
  );
}
