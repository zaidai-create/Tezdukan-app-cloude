"use client";

import type { VariantProps } from "class-variance-authority";
import { type ReactNode, useState } from "react";
import { Button, type buttonVariants } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import type { Change } from "../core/types";
import { type Ask, AskDialog } from "./ask-dialog";
import { useChanges } from "./use-changes";

type Look = VariantProps<typeof buttonVariants>;

/** A button that changes something. With `ask` it first says what will happen (AskDialog). */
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
  ask?: Ask;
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
  const router = useRouter();
  const { run, pending } = useChanges();
  const [open, setOpen] = useState(false);

  const go = async (why?: string) => {
    const patch = reason ? { ...change.patch, reason: why ?? "" } : change.patch;
    const answer = await run([{ ...change, patch }], done);
    if (answer.ok && goTo) router.push(goTo);
    return answer.ok;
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
        <AskDialog
          open={open}
          onOpenChange={setOpen}
          ask={ask}
          reason={reason}
          reasons={reasons}
          pending={pending}
          onGo={go}
        />
      ) : null}
    </>
  );
}
