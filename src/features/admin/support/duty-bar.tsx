"use client";

import { Coffee, Headset } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { formatTime } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { IconTile } from "../ui/panel";
import { useChanges } from "../ui/use-changes";
import { setDuty } from "./actions";

/** "I am here": who is on duty gets the reminders, and new chats when they are shared in turn. */
export function DutyBar({ since, count }: { since: string | null; count: number }) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const [pending, setPending] = useState(false);
  const [moved, setMoved] = useState<{ from: boolean; to: boolean } | null>(null);
  const real = since !== null;
  const on = moved && moved.from === real ? moved.to : real;

  const move = async (next: boolean) => {
    haptic("tap");
    setMoved({ from: real, to: next });
    setPending(true);
    const answer = await setDuty(next).catch(() => null);
    setPending(false);
    if (!answer?.ok) {
      setMoved(null);
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    toast.success(t(next ? "support.duty.started" : "support.duty.ended"), {
      description:
        !next && answer.freed > 0 ? t("support.duty.freed", { count: answer.freed }) : undefined,
    });
  };

  return (
    <div className="glass-panel flex items-center gap-3 rounded-xl px-4 py-3 lg:px-5">
      <IconTile icon={on ? Headset : Coffee} colour={on ? "green" : "amber"} />
      <label htmlFor="duty" className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-base font-semibold text-ink">
          {t(on ? "support.duty.on" : "support.duty.off")}
        </span>
        <span className="block text-sm text-pretty text-muted">
          {on && since ? (
            <>
              {t("support.duty.since")} <bdi dir="ltr">{formatTime(since)}</bdi>
              {" · "}
            </>
          ) : null}
          {on || count > 0 ? t("support.duty.count", { count }) : t("support.duty.offHint")}
        </span>
      </label>
      <Switch
        id="duty"
        aria-label={t("support.duty.label")}
        checked={on}
        disabled={pending}
        onCheckedChange={(next) => void move(next)}
      />
    </div>
  );
}
