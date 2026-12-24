"use client";

import { Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useChanges } from "../ui/use-changes";

/** Takes one line of the log back. */
export function UndoButton({ id, about }: { id: string; about: string }) {
  const t = useTranslations("admin.saved");
  const { undo } = useChanges();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      aria-label={`${t("undo")} · ${about}`}
      onClick={() =>
        start(async () => {
          await undo([id]);
        })
      }
    >
      <Undo2 aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
      {t("undo")}
    </Button>
  );
}
