"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useChanges } from "../ui/use-changes";
import { dropNote } from "./actions";

/** Takes one's own note off the story; Undo puts it back where it was. */
export function DropNote({ id }: { id: string }) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const [pending, setPending] = useState(false);

  const go = async (back: boolean) => {
    setPending(true);
    const answer = await dropNote(id, back).catch(() => null);
    setPending(false);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
    } else if (back) {
      toast.success(t("saved.undone"));
    } else {
      toast.success(t("crm.story.dropped"), {
        duration: 8000,
        action: { label: t("saved.undo"), onClick: () => void go(true) },
      });
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      loading={pending}
      aria-label={t("crm.story.drop")}
      className="shrink-0 text-muted"
      onClick={() => void go(false)}
    >
      <Trash2 aria-hidden strokeWidth={1.75} />
    </Button>
  );
}
