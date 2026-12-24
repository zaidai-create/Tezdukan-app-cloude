"use client";

import { LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { askLock, leavePanel } from "./client";

/** Closes the panel now, before walking away from the computer. */
function useLockNow() {
  const [locking, setLocking] = useState(false);
  const lock = async () => {
    setLocking(true);
    await askLock("admin_lock_now").catch(() => null);
    await leavePanel();
  };
  return { lock: () => void lock(), locking };
}

/** In the top bar: a padlock. */
export function LockButton() {
  const t = useTranslations("admin.lock");
  const { lock, locking } = useLockNow();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={lock}
          disabled={locking}
          aria-label={t("lockNow")}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-glass-hover disabled:opacity-50 max-sm:hidden"
        >
          <LockKeyhole aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{t("lockNow")}</TooltipContent>
    </Tooltip>
  );
}

/** In the menu of a phone, where the bar has no room for it. */
export function LockRow() {
  const t = useTranslations("admin.lock");
  const { lock, locking } = useLockNow();
  return (
    <Button variant="secondary" block loading={locking} onClick={lock} className="mt-5">
      <LockKeyhole aria-hidden strokeWidth={1.75} />
      {t("lockNow")}
    </Button>
  );
}
