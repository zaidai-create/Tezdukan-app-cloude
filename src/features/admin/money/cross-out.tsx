"use client";

import { Eraser } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AskDialog } from "../ui/ask-dialog";
import { useChanges } from "../ui/use-changes";
import { crossOutEntry } from "./actions";

/** Takes one line written by hand out of the sum. It stays in the book, struck through. */
export function CrossOut({ id, amount }: { id: string; amount: string }) {
  const t = useTranslations("admin.money.crossOut");
  const { explain, withPin } = useChanges();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("label", { amount })}
        title={t("label", { amount })}
        onClick={() => setOpen(true)}
      >
        <Eraser aria-hidden strokeWidth={1.75} />
      </Button>
      <AskDialog
        open={open}
        onOpenChange={setOpen}
        ask={{
          title: t("title", { amount }),
          body: t("body"),
          confirm: t("confirm"),
          danger: true,
        }}
        reason
        reasons={[t("reasons.wrongAmount"), t("reasons.wrongDukan"), t("reasons.twice")]}
        pending={pending}
        onGo={async (why) => {
          setPending(true);
          const answer = await withPin(() => crossOutEntry(id, why).catch(() => null));
          setPending(false);
          if (answer?.ok) toast.success(t("done"));
          else toast.error(explain(answer?.error ?? "generic"));
          return answer?.ok === true;
        }}
      />
    </>
  );
}
