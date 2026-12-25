"use client";

import { Smartphone } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PhonePreview } from "./phone-preview";

/** On a phone the preview has no room beside the settings: it opens over them. */
export function PreviewButton() {
  const t = useTranslations("admin.settings");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" className="xl:hidden" onClick={() => setOpen(true)}>
        <Smartphone aria-hidden strokeWidth={1.75} />
        {t("preview")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" showCloseButton aria-describedby={undefined}>
          <SheetHeader>
            <SheetTitle>{t("preview")}</SheetTitle>
          </SheetHeader>
          <SheetBody className="pb-8">
            <PhonePreview />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
