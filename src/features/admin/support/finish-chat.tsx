"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { useChanges } from "../ui/use-changes";
import { finishChat } from "./actions";

/** "Done": the chat leaves the list, and Tez answers the person's next question. */
export function FinishChat({ id }: { id: string }) {
  const t = useTranslations("admin");
  const router = useRouter();
  const { explain } = useChanges();
  const [pending, setPending] = useState(false);

  const finish = async () => {
    setPending(true);
    const answer = await finishChat(id).catch(() => null);
    setPending(false);
    if (!answer?.ok) {
      haptic("warning");
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    haptic("success");
    toast.success(t("support.finished"));
    router.push("/admin/support");
  };

  return (
    <Button size="sm" loading={pending} onClick={() => void finish()}>
      <Check aria-hidden strokeWidth={1.75} />
      {t("support.finish")}
    </Button>
  );
}
