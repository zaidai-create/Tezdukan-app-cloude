"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** On a phone the chat fills the screen, so who it is with opens over it. */
export function DetailsSheet({ children }: { children: ReactNode }) {
  const t = useTranslations("admin.support");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size="icon-sm"
        className="shrink-0 rounded-full lg:hidden"
        onClick={() => setOpen(true)}
      >
        <Info aria-hidden strokeWidth={1.75} />
        <span className="sr-only">{t("about")}</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side="bottom"
          showCloseButton
          aria-describedby={undefined}
        >
          <SheetHeader>
            <SheetTitle>{t("about")}</SheetTitle>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-5">{children}</SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
