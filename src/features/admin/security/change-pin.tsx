"use client";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import { ChoosePin } from "../lock/choose-pin";
import { leavePanel } from "../lock/client";
import { useTryWords } from "../lock/try-words";

/** The PIN now, the new one twice, then the new paper code. */
export function ChangePin() {
  const t = useTranslations("admin.security");
  const words = useTryWords();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <KeyRound aria-hidden strokeWidth={1.75} />
        {t("changePin")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-admin-sheet="" className="max-w-md">
          <DialogHeader className="sr-only">
            <DialogTitle>{t("changePin")}</DialogTitle>
            <DialogDescription>{t("pinHint")}</DialogDescription>
          </DialogHeader>
          <div className="py-3">
            <ChoosePin
              proof="old"
              onDone={() => {
                setOpen(false);
                toast.success(t("changed"));
                router.refresh();
              }}
              onRefused={(answer) => {
                if (answer.step !== "open") {
                  void leavePanel();
                  return;
                }
                setOpen(false);
                toast.error(words(answer));
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
