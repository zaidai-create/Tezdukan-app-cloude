"use client";

import { cn } from "cn";
import type { VariantProps } from "class-variance-authority";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { formatRs } from "@/lib/money";
import {
  buildPatch,
  type FieldInput,
  type FieldProblem,
  type FieldSpec,
  isAsked,
  limitsOf,
  toValue,
} from "../core/fields";
import { FIRST_DAY } from "../core/period";
import { Field } from "../ui/fields";
import { useChanges } from "../ui/use-changes";
import { showProblem } from "../ui/show-problem";
import { crossOutEntry, writeEntry } from "./actions";
import { balanceTone } from "./balance";
import { effectOf, type Entry, type EntryKind, entryKinds, payMethods } from "./schemas";

type Look = VariantProps<typeof buttonVariants>;
type Shop = { id: string; name: string; balance: number };

/** Money that changed hands, or a correction, written in one dukan's book. */
export function EntrySheet({
  shop,
  today,
  kind = "payment",
  children,
  variant = "secondary",
  size = "sm",
  className,
}: {
  shop: Shop;
  /** The last day an entry may have. */
  today: string;
  kind?: EntryKind;
  children: ReactNode;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.money");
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
            <SheetTitle>{t("entry.title")}</SheetTitle>
            <p dir="auto" className="truncate match-parent text-sm text-muted">
              {shop.name}
            </p>
          </SheetHeader>
          <EntryForm shop={shop} today={today} kind={kind} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function EntryForm({
  shop,
  today,
  kind,
  onDone,
}: {
  shop: Shop;
  today: string;
  kind: EntryKind;
  onDone: () => void;
}) {
  const t = useTranslations("admin");
  const { explain, withPin } = useChanges();
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState<Record<string, FieldInput>>({ kind, side: "more", on: today });
  const [problems, setProblems] = useState<Record<string, FieldProblem | "refused">>({});
  const chosen = entryKinds.find((item) => item === now.kind) ?? "payment";

  const specs = useMemo<FieldSpec[]>(
    () => [
      {
        kind: "choice",
        name: "kind",
        label: t("money.entry.kind"),
        hint: t(`money.entry.kindHint.${chosen}`),
        options: entryKinds.map((value) => ({ value, label: t(`money.entry.kinds.${value}`) })),
        required: true,
      },
      {
        kind: "choice",
        name: "side",
        label: t("money.entry.side"),
        options: [
          { value: "more", label: t("money.entry.more") },
          { value: "less", label: t("money.entry.less") },
        ],
        required: true,
        when: { field: "kind", is: ["adjustment"] },
      },
      {
        kind: "rupees",
        name: "amount_paisa",
        label: t("money.entry.amount"),
        required: true,
        half: true,
      },
      {
        kind: "day",
        name: "on",
        label: t("money.entry.on"),
        min: FIRST_DAY,
        max: today,
        required: true,
        half: true,
      },
      {
        kind: "pick",
        name: "method",
        label: t("money.entry.method"),
        options: payMethods.map((value) => ({ value, label: t(`orders.pay.${value}`) })),
        required: true,
        half: true,
        when: { field: "kind", is: ["payment", "payout"] },
      },
      {
        kind: "text",
        name: "reference",
        label: t("money.entry.reference"),
        max: 60,
        dir: "ltr",
        half: true,
        when: { field: "kind", is: ["payment", "payout"] },
      },
      {
        kind: "long",
        name: "note",
        label: chosen === "adjustment" ? t("reason.label") : t("money.entry.note"),
        hint: chosen === "adjustment" ? t("reason.hint") : undefined,
        max: 300,
        rows: 2,
        dir: "auto",
        required: chosen === "adjustment",
      },
    ],
    [chosen, t, today],
  );

  const amountSpec = specs.find((spec) => spec.name === "amount_paisa");
  const typed = amountSpec ? toValue(amountSpec, now.amount_paisa ?? "") : null;
  const paisa = typed?.ok && typeof typed.value === "number" ? typed.value : 0;
  const signed = chosen === "adjustment" && now.side === "less" ? -paisa : paisa;
  const after = shop.balance + effectOf({ kind: chosen, amount: signed });

  const problemText = (spec: FieldSpec) => {
    const problem = problems[spec.name];
    return problem ? t(`form.problems.${problem}`, limitsOf(spec)) : null;
  };

  const save = async () => {
    const built = buildPatch(specs, {}, now, true);
    // Under one rupee is a slip of the finger; the database refuses it too.
    if (!built.problems.amount_paisa && paisa < 100) built.problems.amount_paisa = "required";
    setProblems(built.problems);
    if (Object.keys(built.problems).length > 0) return;
    const text = (name: string) => {
      const value = built.patch[name];
      return typeof value === "string" ? value : null;
    };
    const entry: Entry = {
      shop: shop.id,
      kind: chosen,
      amount: signed,
      method: payMethods.find((method) => method === text("method")) ?? null,
      reference: text("reference"),
      note: text("note"),
      on: text("on") ?? today,
    };
    setPending(true);
    const answer = await withPin(() => writeEntry(entry).catch(() => null));
    setPending(false);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      const field = answer?.field === "happened_on" ? "on" : answer?.field;
      if (field && specs.some((spec) => spec.name === field)) setProblems({ [field]: "refused" });
      return;
    }
    toast.success(t("money.entry.done", { name: shop.name }), {
      duration: 8000,
      action: {
        label: t("saved.undo"),
        onClick: () => {
          void withPin(() =>
            crossOutEntry(answer.id, t("money.entry.undoReason")).catch(() => null),
          ).then((undone) =>
            undone?.ok
              ? toast.success(t("saved.undone"))
              : toast.error(explain(undone?.error ?? "generic")),
          );
        },
      },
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
        <div className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
          {specs
            .filter((spec) => isAsked(spec, now))
            .map((spec) => (
              <Field
                key={spec.name}
                spec={spec}
                value={now[spec.name] ?? ""}
                problem={problemText(spec)}
                disabled={pending}
                onChange={(value) => {
                  setNow((current) => ({ ...current, [spec.name]: value }));
                  setProblems(({ [spec.name]: _fixed, ...rest }) => rest);
                }}
              />
            ))}
        </div>
        <div aria-live="polite" className="rounded-lg bg-subtle p-4">
          <p className="text-sm font-semibold text-muted">{t("money.entry.after")}</p>
          <p className="num mt-1 flex flex-wrap items-center gap-x-2 font-heading text-xl font-bold">
            <Amount paisa={shop.balance} />
            {after === shop.balance ? null : (
              <>
                <ArrowRight
                  aria-hidden
                  className="size-5 text-muted rtl:-scale-x-100"
                  strokeWidth={1.75}
                />
                <Amount paisa={after} />
              </>
            )}
          </p>
          <p className="mt-0.5 text-sm text-pretty text-muted">
            {after > 0
              ? t("money.entry.theyOwe", { name: shop.name, amount: formatRs(after) })
              : after < 0
                ? t("money.entry.weOwe", { name: shop.name, amount: formatRs(-after) })
                : t("money.entry.clear", { name: shop.name })}
          </p>
        </div>
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3">
        <p className="min-w-0 text-sm text-pretty text-muted">{t("money.entry.told")}</p>
        <Button type="submit" loading={pending} className="min-w-32 shrink-0">
          {t("form.save")}
        </Button>
      </div>
    </form>
  );
}

const Amount = ({ paisa }: { paisa: number }) => (
  <span className={cn(balanceTone(paisa))}>{formatRs(Math.abs(paisa))}</span>
);
