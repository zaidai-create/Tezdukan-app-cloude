"use client";

import { Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePin } from "../lock/pin-gate";
import { AskDialog } from "../ui/ask-dialog";
import { takeBackUpload } from "./actions";
import type { UploadKind } from "./columns";

/** Puts everything one file did back the way it was, after asking. */
export function TakeBackButton({
  id,
  file,
  kind,
  onDone,
}: {
  id: string;
  file: string;
  kind: UploadKind;
  onDone?: () => void;
}) {
  const t = useTranslations("admin");
  const { ensurePin, withPin } = usePin();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const go = async () => {
    if (!(await ensurePin())) return false;
    setPending(true);
    let undone = 0;
    for (;;) {
      const answer = await withPin(() => takeBackUpload(id).catch(() => null));
      if (!answer?.ok) {
        setPending(false);
        toast.error(t(`errors.${answer?.error ?? "generic"}`));
        return false;
      }
      undone += answer.undone;
      if (answer.more) continue;
      setPending(false);
      toast.success(
        t("upload.backDone", { count: undone }),
        answer.kept > 0 ? { description: t("upload.backKept", { count: answer.kept }) } : undefined,
      );
      onDone?.();
      return true;
    }
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="-me-3 shrink-0" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
        {t("upload.takeBack")}
      </Button>
      <AskDialog
        open={open}
        onOpenChange={setOpen}
        pending={pending}
        ask={{
          title: t("upload.backTitle", { file }),
          body: t(`upload.${kind}.backBody`),
          confirm: t("upload.takeBack"),
        }}
        onGo={go}
      />
    </>
  );
}
