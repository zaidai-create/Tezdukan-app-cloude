"use client";

import { Copy, KeyRound, MessageSquareShare } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { whatsappHref } from "@/lib/contact";
import { haptic } from "@/lib/haptics";
import { AskDialog } from "../ui/ask-dialog";
import { useChanges } from "../ui/use-changes";
import { giveNewPassword } from "./actions";

/** For someone who forgot their password: asks first, then shows the new one a single time. */
export function NewPassword({ id, name, phone }: { id: string; name: string; phone: string }) {
  const t = useTranslations("admin.users.password");
  const { explain, withPin } = useChanges();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState<string | null>(null);

  const give = async (): Promise<boolean> => {
    setPending(true);
    const answer = await withPin(() => giveNewPassword(id).catch(() => null));
    setPending(false);
    if (!answer?.ok) {
      haptic("warning");
      toast.error(explain(answer?.error ?? "generic"));
      return false;
    }
    haptic("success");
    setPassword(answer.password);
    return true;
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      // The password is on the screen: it can still be read out or written down.
      haptic("warning");
    }
  };

  const chat = password ? whatsappHref(phone, t("message", { password })) : null;
  return (
    <>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        <KeyRound aria-hidden strokeWidth={1.75} />
        {t("button")}
      </Button>
      <AskDialog
        open={asking}
        onOpenChange={setAsking}
        ask={{ title: t("title", { name }), body: t("body"), confirm: t("confirm") }}
        pending={pending}
        onGo={give}
      />
      <Dialog open={password !== null} onOpenChange={(open) => (open ? null : setPassword(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("readyTitle")}</DialogTitle>
            <DialogDescription>{t("readyBody", { name })}</DialogDescription>
          </DialogHeader>
          <p
            dir="ltr"
            className="num rounded-lg bg-primary-soft px-4 py-5 text-center text-2xl font-bold tracking-wide text-primary-strong select-all"
          >
            {password}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="grow"
              onClick={() => (password ? void copy(password) : undefined)}
            >
              <Copy aria-hidden strokeWidth={1.75} />
              {t("copy")}
            </Button>
            {chat ? (
              <Button asChild variant="secondary" className="grow">
                <a href={chat} target="_blank" rel="noopener noreferrer">
                  <MessageSquareShare aria-hidden strokeWidth={1.75} />
                  {t("send")}
                </a>
              </Button>
            ) : null}
          </div>
          <DialogFooter>
            <Button onClick={() => setPassword(null)}>{t("done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
