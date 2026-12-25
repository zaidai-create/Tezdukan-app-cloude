"use client";

import { cn } from "cn";
import type { VariantProps } from "class-variance-authority";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { normalizePkMobile } from "@/lib/phone";
import { type FieldProblem, type FieldSpec, limitsOf } from "../core/fields";
import { type AssignableDesk, deskPresets, desks } from "../desks";
import { AskDialog } from "../ui/ask-dialog";
import { Field } from "../ui/fields";
import { SegmentChoice } from "../ui/segments";
import { useChanges } from "../ui/use-changes";
import { showProblem } from "../ui/show-problem";
import { setSeat } from "./actions";
import type { Seat } from "./schemas";

type Look = VariantProps<typeof buttonVariants>;
export type SeatMember = {
  name: string;
  phone: string;
  owner: boolean;
  desks: AssignableDesk[];
};
const presets = Object.keys(deskPresets) as (keyof typeof deskPresets)[];

/** Add someone to the team by phone number, or change what they may do. */
export function SeatSheet({
  member,
  children,
  variant = "secondary",
  size = "sm",
  className,
}: {
  member?: SeatMember;
  children: ReactNode;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.team");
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
            <SheetTitle>{member ? t("editTitle") : t("addTitle")}</SheetTitle>
            {member ? (
              <p dir="auto" className="truncate match-parent text-sm text-muted">
                {member.name}
              </p>
            ) : null}
          </SheetHeader>
          <SeatForm member={member} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function SeatForm({ member, onDone }: { member?: SeatMember; onDone: () => void }) {
  const t = useTranslations("admin");
  const id = useId();
  const { explain, undo, withPin } = useChanges();
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"staff" | "owner">(member?.owner ? "owner" : "staff");
  // Someone made an owner had every desk: starting from none asks for a real choice.
  const [chosen, setChosen] = useState<AssignableDesk[]>(
    member && !member.owner ? member.desks : [],
  );
  const [problems, setProblems] = useState<{ phone?: FieldProblem; desks?: boolean }>({});

  const phoneSpec: FieldSpec = {
    kind: "phone",
    name: "phone",
    label: t("fields.phone"),
    hint: t("team.phoneHint"),
    required: true,
  };

  const choose = (next: readonly AssignableDesk[]) => {
    setChosen(desks.filter((desk) => next.includes(desk)));
    setProblems(({ phone: kept }) => ({ phone: kept }));
  };
  const isPreset = (list: readonly AssignableDesk[]) =>
    list.length === chosen.length && list.every((desk) => chosen.includes(desk));

  const send = async (seat: Seat, done: string): Promise<boolean> => {
    setPending(true);
    const answer = await withPin(() => setSeat(seat).catch(() => null));
    setPending(false);
    if (!answer?.ok) {
      toast.error(
        answer?.error === "person_not_found"
          ? t("team.notYet")
          : explain(answer?.error ?? "generic"),
        answer?.error === "person_not_found" ? { duration: 9000 } : undefined,
      );
      return false;
    }
    const line = answer.undo;
    toast.success(done, {
      duration: 8000,
      action: line ? { label: t("saved.undo"), onClick: () => void undo([line]) } : undefined,
    });
    onDone();
    return true;
  };

  const save = () => {
    const number = member ? member.phone : normalizePkMobile(phone);
    const wrong = {
      phone: number ? undefined : phone.trim() === "" ? ("required" as const) : ("phone" as const),
      desks: role === "staff" && chosen.length === 0,
    };
    setProblems(wrong);
    if (!number || wrong.desks) return;
    void send(
      { phone: number, role, desks: role === "staff" ? chosen : [] },
      member ? t("team.saved", { name: member.name }) : t("team.added"),
    );
  };

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        save();
        showProblem(event.currentTarget);
      }}
    >
      <SheetBody className="flex flex-col gap-6">
        {member ? null : (
          <Field
            spec={phoneSpec}
            value={phone}
            problem={
              problems.phone ? t(`form.problems.${problems.phone}`, limitsOf(phoneSpec)) : null
            }
            disabled={pending}
            onChange={(value) => {
              setPhone(typeof value === "string" ? value : "");
              setProblems(({ desks: kept }) => ({ desks: kept }));
            }}
          />
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink">{t("team.may")}</p>
          <SegmentChoice
            label={t("team.may")}
            value={role}
            disabled={pending}
            onChange={setRole}
            options={[
              { value: "staff", label: t("team.some") },
              { value: "owner", label: t("team.all") },
            ]}
          />
        </div>
        {role === "owner" ? (
          <p className="flex items-start gap-3 rounded-lg bg-awning-soft p-4 text-base text-pretty text-awning-ink">
            <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
            {t("team.ownerNote")}
          </p>
        ) : (
          <fieldset
            className="flex min-w-0 flex-col gap-3"
            aria-describedby={problems.desks ? `${id}-desks` : undefined}
          >
            <legend className="sr-only">{t("team.desksTitle")}</legend>
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={pending}
                  aria-pressed={isPreset(deskPresets[preset])}
                  onClick={() => choose(deskPresets[preset])}
                  className="min-h-11 rounded-full border border-border px-4 text-sm font-semibold text-ink transition-colors outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary-strong"
                >
                  {t(`team.presets.${preset}`)}
                </button>
              ))}
            </div>
            {problems.desks ? (
              <p id={`${id}-desks`} data-problem="" className="text-sm text-danger-ink">
                {t("team.pickOne")}
              </p>
            ) : null}
            <ul
              className={cn(
                "flex flex-col divide-y divide-border rounded-lg border",
                problems.desks ? "border-danger-ink" : "border-border",
              )}
            >
              {desks.map((desk) => (
                <li key={desk}>
                  <label
                    htmlFor={`${id}-${desk}`}
                    className="flex min-h-16 cursor-pointer items-center gap-3.5 px-4 py-2.5 transition-colors hover:bg-subtle"
                  >
                    <Checkbox
                      id={`${id}-${desk}`}
                      checked={chosen.includes(desk)}
                      disabled={pending}
                      onCheckedChange={(on) =>
                        choose(
                          on === true ? [...chosen, desk] : chosen.filter((item) => item !== desk),
                        )
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-base font-semibold text-ink">
                        {t(`desks.${desk}`)}
                      </span>
                      <span className="block text-sm text-pretty text-muted">
                        {t(`team.can.${desk}`)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3">
        {member ? (
          <Button
            variant="ghost"
            className="-ms-3 text-danger-ink"
            disabled={pending}
            onClick={() => setAsking(true)}
          >
            {t("team.remove")}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" loading={pending} className="min-w-32 shrink-0">
          {member ? t("form.save") : t("form.add")}
        </Button>
      </div>
      {member ? (
        <AskDialog
          open={asking}
          onOpenChange={setAsking}
          ask={{
            title: t("team.removeTitle", { name: member.name }),
            body: t("team.removeBody"),
            confirm: t("team.remove"),
            danger: true,
          }}
          pending={pending}
          onGo={() =>
            send(
              { phone: member.phone, role: "none", desks: [] },
              t("team.removed", { name: member.name }),
            )
          }
        />
      ) : null}
    </form>
  );
}
