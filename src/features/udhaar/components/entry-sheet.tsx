"use client";

import { cn } from "cn";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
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
import { haptic } from "@/lib/haptics";
import { formatRs, parseRupees } from "@/lib/money";
import { addKhataEntry, removeKhataEntry } from "../actions";
import type { KhataKind } from "../schemas";

const quick = [100, 500, 1000, 5000] as const;

/**
 * The two big buttons at the foot of a customer's khata, as on a paper bahi: "Diye" (goods on
 * udhaar, in red) and "Liye" (money received, in green). Each opens one amount field.
 */
export function EntryButtons({ customerId, name }: { customerId: string; name: string }) {
  const t = useTranslations("udhaar");
  const [kind, setKind] = useState<KhataKind | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Button
          size="lg"
          variant="danger"
          className="h-14 text-base"
          onClick={() => {
            haptic("tap");
            setKind("gave");
          }}
        >
          <ArrowUpRight aria-hidden />
          {t("gave")}
        </Button>
        <Button
          size="lg"
          className="h-14 text-base"
          onClick={() => {
            haptic("tap");
            setKind("got");
          }}
        >
          <ArrowDownLeft aria-hidden />
          {t("got")}
        </Button>
      </div>
      {kind ? (
        <EntrySheet
          key={kind}
          customerId={customerId}
          name={name}
          kind={kind}
          onClose={() => setKind(null)}
        />
      ) : null}
    </>
  );
}

function EntrySheet({
  customerId,
  name,
  kind,
  onClose,
}: {
  customerId: string;
  name: string;
  kind: KhataKind;
  onClose: () => void;
}) {
  const t = useTranslations("udhaar");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, startSaving] = useTransition();
  const paisa = parseRupees(amount);
  const valid = paisa !== null && paisa > 0;

  const save = () => {
    if (!valid || paisa === null) return;
    startSaving(async () => {
      const result = await addKhataEntry({
        customerId,
        kind,
        amountPaisa: paisa,
        note: note.trim() || undefined,
      });
      if (!result.ok) {
        haptic("warning");
        toast.error(t(`errors.${result.error}`));
        return;
      }
      haptic("success");
      toast.success(t(kind === "gave" ? "savedGave" : "savedGot", { amount: formatRs(paisa) }), {
        action: {
          label: t("undo"),
          onClick: () => void removeKhataEntry(result.data.id),
        },
      });
      onClose();
    });
  };

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className={cn(kind === "gave" ? "text-danger-ink" : "text-primary-strong")}>
            {t(kind === "gave" ? "gaveTitle" : "gotTitle", { name })}
          </SheetTitle>
          <SheetDescription>{t(kind === "gave" ? "gaveHint" : "gotHint")}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">{t("amount")}</span>
            <span className="relative">
              <span className="num pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 font-heading text-2xl font-bold text-muted">
                {t("currency")}
              </span>
              <Input
                autoFocus
                inputMode="decimal"
                enterKeyHint="done"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value.replace(/[^\d.,]/g, "").slice(0, 12))
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") save();
                }}
                className="num h-16 ps-14 font-heading text-3xl font-bold"
                aria-label={t("amount")}
              />
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            {quick.map((rupees) => (
              <button
                key={rupees}
                type="button"
                onClick={() => setAmount(String(rupees))}
                className="num inline-flex h-10 items-center rounded-full border border-border bg-surface px-4 text-sm font-semibold text-ink active:bg-subtle"
              >
                {formatRs(rupees * 100)}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">{t("note")}</span>
            <Input
              value={note}
              maxLength={200}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t("notePlaceholder")}
            />
          </label>
        </SheetBody>
        <SheetFooter>
          <Button
            size="lg"
            block
            loading={saving}
            disabled={!valid}
            variant={kind === "gave" ? "danger" : "primary"}
            onClick={save}
          >
            {valid && paisa !== null ? t("saveAmount", { amount: formatRs(paisa) }) : t("save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Takes a mistaken line out of the balance; it stays in the book, struck through. */
export function RemoveEntryButton({ entryId }: { entryId: string }) {
  const t = useTranslations("udhaar");
  const [pending, startPending] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startPending(async () => {
          const result = await removeKhataEntry(entryId);
          if (result.ok) toast.success(t("removed"));
          else toast.error(t(`errors.${result.error}`));
        })
      }
      className="text-xs font-semibold text-muted underline-offset-2 hover:underline disabled:opacity-50"
    >
      {t("remove")}
    </button>
  );
}
