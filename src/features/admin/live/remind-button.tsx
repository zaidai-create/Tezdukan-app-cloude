"use client";

import { BellRing } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { remindDukan } from "./actions";

/** Sends the dukan one more message about an order that waits, and says how that went. */
export function useRemind() {
  const t = useTranslations("admin");
  const [pending, setPending] = useState(false);
  const remind = useCallback(
    async (orderId: string) => {
      setPending(true);
      const answer = await remindDukan(orderId).catch(() => null);
      setPending(false);
      if (answer?.ok) {
        haptic("success");
        toast.success(t("live.remindDone"));
      } else if (answer?.error === "rate_limited") {
        toast.info(t("live.remindSoon"));
      } else if (answer?.error === "nobody_there") {
        toast.error(t("live.remindNobody"));
      } else {
        toast.error(t(`errors.${answer?.error ?? "generic"}`));
      }
    },
    [t],
  );
  return { remind, pending };
}

export function RemindButton({ orderId }: { orderId: string }) {
  const t = useTranslations("admin.live");
  const { remind, pending } = useRemind();
  return (
    <Button size="md" variant="secondary" loading={pending} onClick={() => void remind(orderId)}>
      <BellRing aria-hidden strokeWidth={1.75} />
      {t("remind")}
    </Button>
  );
}
