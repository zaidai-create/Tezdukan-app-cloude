"use client";

import type { VariantProps } from "class-variance-authority";
import { ArrowRight, Eraser } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { formatRs, paisaToRupees } from "@/lib/money";
import {
  buildPatch,
  type FieldInput,
  type FieldProblem,
  type FieldSpec,
  isAsked,
  limitsOf,
  toValue,
} from "../core/fields";
import { AskDialog } from "../ui/ask-dialog";
import { Field } from "../ui/fields";
import { showProblem } from "../ui/show-problem";
import { useChanges } from "../ui/use-changes";
import { crossOutRiderMoney, writeRiderMoney } from "./actions";
import { isCashKind, type MoneyKind, moneyKinds } from "./schemas";

type Look = VariantProps<typeof buttonVariants>;
type Who = { id: string; name: string; cash: number; owed: number };

/** Cash a rider hands in, pay they get, or a correction. Asks for the PIN. */
export function RiderMoney({
  rider,
  kind,
  children,
  variant = "secondary",
  size = "md",
  className,
}: {
  rider: Who;
  kind: MoneyKind;
  children: ReactNode;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.riders.money");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <p dir="auto" className="truncate match-parent text-sm text-muted">
              {rider.name}
            </p>
          </SheetHeader>
          <MoneyForm rider={rider} kind={kind} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

/** The whole sum is what usually changes hands, so it stands there already. */
const whole = (rider: Who, kind: MoneyKind): string => {
  const paisa = kind === "handed" ? rider.cash : kind === "paid" ? rider.owed : 0;
  return paisa > 0 ? String(paisaToRupees(paisa)) : "";
};

function MoneyForm({ rider, kind, onDone }: { rider: Who; kind: MoneyKind; onDone: () => void }) {
  const t = useTranslations("admin");
  const { explain, withPin } = useChanges();
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState<Record<string, FieldInput>>({
    kind,
    side: "less",
    amount_paisa: whole(rider, kind),
  });
  const [problems, setProblems] = useState<Record<string, FieldProblem | "refused">>({});
  const chosen = moneyKinds.find((item) => item === now.kind) ?? kind;
  const fix = chosen === "cash_fix" || chosen === "pay_fix";

  const specs = useMemo<FieldSpec[]>(
    () => [
      {
        kind: "choice",
        name: "kind",
        label: t("riders.money.kind"),
        hint: t(`riders.money.kindHint.${chosen}`),
        options: moneyKinds.map((value) => ({ value, label: t(`riders.money.kinds.${value}`) })),
        required: true,
      },
      {
        kind: "choice",
        name: "side",
        label: t("riders.money.side"),
        options: [
          { value: "less", label: t("riders.money.less") },
          { value: "more", label: t("riders.money.more") },
        ],
        required: true,
        when: { field: "kind", is: ["cash_fix", "pay_fix"] },
      },
      {
        kind: "rupees",
        name: "amount_paisa",
        label: t("money.entry.amount"),
        required: true,
      },
      {
        kind: "long",
        name: "note",
        label: fix ? t("reason.label") : t("money.entry.note"),
        max: 300,
        rows: 2,
        dir: "auto",
        required: fix,
      },
    ],
    [chosen, fix, t],
  );
  const amountSpec = specs.find((spec) => spec.name === "amount_paisa");
  const typed = amountSpec ? toValue(amountSpec, now.amount_paisa ?? "") : null;
  const paisa = typed?.ok && typeof typed.value === "number" ? typed.value : 0;
  const amount = fix && now.side === "less" ? -paisa : paisa;
  const before = isCashKind(chosen) ? rider.cash : rider.owed;
  const after = before + (fix ? amount : -paisa);

  const save = async () => {
    const built = buildPatch(specs, {}, now, true);
    if (!built.problems.amount_paisa && paisa < 100) built.problems.amount_paisa = "required";
    setProblems(built.problems);
    if (Object.keys(built.problems).length > 0) return;
    const { note } = built.patch;
    setPending(true);
    const answer = await withPin(() =>
      writeRiderMoney({
        rider: rider.id,
        kind: chosen,
        amount,
        note: typeof note === "string" ? note : null,
      }).catch(() => null),
    );
    setPending(false);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      const field = answer?.field;
      if (field && specs.some((spec) => spec.name === field)) setProblems({ [field]: "refused" });
      return;
    }
    toast.success(t(`riders.money.done.${chosen}`, { name: rider.name }));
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
      <SheetBody className="flex flex-col gap-5">
        {specs
          .filter((spec) => isAsked(spec, now))
          .map((spec) => {
            const problem = problems[spec.name];
            return (
              <Field
                key={spec.name}
                spec={spec}
                value={now[spec.name] ?? ""}
                problem={problem ? t(`form.problems.${problem}`, limitsOf(spec)) : null}
                disabled={pending}
                onChange={(value) => {
                  setNow((current) => {
                    const next = { ...current, [spec.name]: value };
                    const other = moneyKinds.find((item) => item === value);
                    if (spec.name === "kind" && other) next.amount_paisa = whole(rider, other);
                    return next;
                  });
                  setProblems(({ [spec.name]: _fixed, ...rest }) => rest);
                }}
              />
            );
          })}
        <div aria-live="polite" className="rounded-lg bg-subtle p-4">
          <p className="text-sm font-semibold text-muted">
            {isCashKind(chosen) ? t("riders.money.cashAfter") : t("riders.money.payAfter")}
          </p>
          <p className="num mt-1 flex flex-wrap items-center gap-x-2 font-heading text-xl font-bold text-ink">
            <bdi dir="ltr">{formatRs(before)}</bdi>
            {after === before ? null : (
              <>
                <ArrowRight
                  aria-hidden
                  className="size-5 text-muted rtl:-scale-x-100"
                  strokeWidth={1.75}
                />
                <bdi dir="ltr" className={after < 0 ? "text-danger-ink" : undefined}>
                  {formatRs(after)}
                </bdi>
              </>
            )}
          </p>
        </div>
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3">
        <p className="min-w-0 text-sm text-pretty text-muted">{t("riders.money.told")}</p>
        <Button type="submit" loading={pending} className="min-w-32 shrink-0">
          {t("form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Takes one line written by hand out of the sum. It stays in the account, struck through. */
export function CrossOutLine({ id, amount }: { id: string; amount: string }) {
  const t = useTranslations("admin");
  const { explain, withPin } = useChanges();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const label = t("money.crossOut.label", { amount });
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <Eraser aria-hidden strokeWidth={1.75} />
      </Button>
      <AskDialog
        open={open}
        onOpenChange={setOpen}
        ask={{
          title: t("money.crossOut.title", { amount }),
          body: t("riders.money.crossOutBody"),
          confirm: t("money.crossOut.confirm"),
          danger: true,
        }}
        reason
        reasons={[t("money.crossOut.reasons.wrongAmount"), t("money.crossOut.reasons.twice")]}
        pending={pending}
        onGo={async (why) => {
          setPending(true);
          const answer = await withPin(() => crossOutRiderMoney(id, why).catch(() => null));
          setPending(false);
          if (answer?.ok) toast.success(t("money.crossOut.done"));
          else toast.error(explain(answer?.error ?? "generic"));
          return answer?.ok === true;
        }}
      />
    </>
  );
}
