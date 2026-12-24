"use client";

import type { VariantProps } from "class-variance-authority";
import { Ticket } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { type FieldSpec, toValue } from "../core/fields";
import { Field } from "../ui/fields";
import { useChanges } from "../ui/use-changes";
import { showProblem } from "../ui/show-problem";
import { giveCoupon } from "./actions";

type Look = VariantProps<typeof buttonVariants>;
const amounts = ["5000", "10000", "20000", "own"] as const;
const lengths = ["7", "30", "60"] as const;
const whys = ["late", "missing", "wrong", "cancelled", "other"] as const;

/**
 * Something went wrong with an order: rupees off the next one, for this person alone. How much
 * one may give is a setting; the promotions desk may give more (admin_give_coupon).
 */
export function GiftButton({
  person,
  order,
  variant = "secondary",
  size = "sm",
  className,
}: {
  person: { id: string; name: string };
  /** The order it is about. */
  order?: { id: string; number: string };
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.crm.gift");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        <Ticket aria-hidden strokeWidth={1.75} />
        {t("button")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <p className="flex min-w-0 gap-1 text-sm text-muted">
              <span dir="auto" className="truncate">
                {person.name}
              </span>
              {order ? <bdi className="num shrink-0">· {order.number}</bdi> : null}
            </p>
          </SheetHeader>
          <GiftForm person={person.id} order={order?.id ?? null} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function GiftForm({
  person,
  order,
  onDone,
}: {
  person: string;
  order: string | null;
  onDone: () => void;
}) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const [amount, setAmount] = useState<(typeof amounts)[number]>("5000");
  const [own, setOwn] = useState("");
  const [days, setDays] = useState<(typeof lengths)[number]>("30");
  const [why, setWhy] = useState<(typeof whys)[number] | null>(null);
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState<"amount" | "why" | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [pending, setPending] = useState(false);

  const ownSpec: FieldSpec = {
    kind: "rupees",
    name: "amount",
    label: t("crm.gift.own"),
    required: true,
  };
  const wordsSpec: FieldSpec = {
    kind: "long",
    name: "note",
    label: t(why === "other" ? "crm.gift.what" : "crm.gift.more"),
    max: 240,
    rows: 2,
    required: why === "other",
  };

  const save = async () => {
    const typed = toValue(ownSpec, own);
    const paisa = amount === "own" ? (typed.ok ? Number(typed.value) : 0) : Number(amount);
    if (!(paisa >= 1000)) return setProblem("amount");
    if (why === null || (why === "other" && words.trim().length < 3)) return setProblem("why");
    setPending(true);
    const reason = why === "other" ? "" : t(`crm.gift.whys.${why}`);
    const answer = await giveCoupon({
      person,
      order,
      amount_paisa: paisa,
      days: Number(days),
      note: [reason, words.trim()].filter(Boolean).join(": "),
    }).catch(() => null);
    setPending(false);
    if (!answer?.ok) {
      haptic("warning");
      if (answer && answer.limit !== null) setLimit(answer.limit);
      else toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    haptic("success");
    toast.success(t("crm.gift.given", { amount: `\u2068${formatRs(paisa)}\u2069` }), {
      description: t("crm.gift.code", { code: `\u2066${answer.code}\u2069` }),
    });
    onDone();
  };

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
        showProblem(event.currentTarget);
      }}
    >
      <SheetBody className="flex flex-col gap-6">
        <div className="flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-ink">{t("crm.gift.amount")}</p>
          <ChoiceChips
            label={t("crm.gift.amount")}
            options={amounts}
            value={amount}
            onChange={(next) => {
              setAmount(next);
              setProblem(null);
              setLimit(null);
            }}
            render={(item) => (item === "own" ? t("crm.gift.own") : formatRs(Number(item)))}
          />
          {amount === "own" ? (
            <Field
              spec={ownSpec}
              value={own}
              onChange={(value) => {
                setOwn(typeof value === "string" ? value : "");
                setProblem(null);
                setLimit(null);
              }}
              problem={problem === "amount" ? t("crm.gift.low") : null}
            />
          ) : null}
          {limit !== null ? (
            <p role="alert" data-problem="" className="text-sm text-danger-ink">
              {t("crm.gift.tooMuch", { amount: `\u2068${formatRs(limit)}\u2069` })}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-ink">{t("crm.gift.why")}</p>
          <ChoiceChips
            label={t("crm.gift.why")}
            options={whys}
            value={why}
            onChange={(next) => {
              setWhy(next);
              setProblem(null);
            }}
            render={(item) => t(`crm.gift.whys.${item}`)}
          />
          {problem === "why" ? (
            <p role="alert" data-problem="" className="text-sm text-danger-ink">
              {t("crm.gift.sayWhy")}
            </p>
          ) : null}
        </div>
        <Field
          spec={wordsSpec}
          value={words}
          onChange={(value) => {
            setWords(typeof value === "string" ? value : "");
            setProblem(null);
          }}
        />
        <div className="flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-ink">{t("crm.gift.length")}</p>
          <ChoiceChips
            label={t("crm.gift.length")}
            options={lengths}
            value={days}
            onChange={setDays}
            render={(item) => t("crm.gift.days", { days: Number(item) })}
          />
        </div>
        <p className="text-sm text-pretty text-muted">{t("crm.gift.hint")}</p>
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-end border-t border-border bg-surface px-5 py-3">
        <Button type="submit" loading={pending} className="min-w-36">
          {t("crm.gift.give")}
        </Button>
      </div>
    </form>
  );
}
