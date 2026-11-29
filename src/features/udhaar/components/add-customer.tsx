"use client";

import { UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useRouter } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { addKhataCustomer } from "../actions";

/** "Add customer": a name (and a phone for WhatsApp reminders), then straight to their page. */
export function AddCustomerButton({ block = false }: { block?: boolean }) {
  const t = useTranslations("udhaar");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, startSaving] = useTransition();

  const save = () => {
    if (!name.trim()) return;
    startSaving(async () => {
      const result = await addKhataCustomer({ name, phone: phone.trim() || undefined });
      if (!result.ok) {
        haptic("warning");
        toast.error(t(`errors.${result.error}`));
        return;
      }
      haptic("success");
      setOpen(false);
      router.push(`/dukan/udhaar/${result.data.id}`);
    });
  };

  return (
    <>
      <Button size="lg" block={block} onClick={() => setOpen(true)}>
        <UserPlus aria-hidden />
        {t("addCustomer")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{t("addCustomer")}</SheetTitle>
            <SheetDescription>{t("addCustomerHint")}</SheetDescription>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-ink">{t("name")}</span>
              <Input
                autoFocus
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("namePlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-ink">{t("phone")}</span>
              <Input
                type="tel"
                inputMode="tel"
                value={phone}
                maxLength={16}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="0300 1234567"
              />
              <span className="text-sm text-muted">{t("phoneHint")}</span>
            </label>
          </SheetBody>
          <SheetFooter>
            <Button size="lg" block loading={saving} disabled={!name.trim()} onClick={save}>
              {t("addCustomer")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
