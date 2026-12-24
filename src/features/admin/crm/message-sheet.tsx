"use client";

import { BellRing, Send, Ticket, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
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
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useMediaQuery } from "@/hooks/use-media-query";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { PhoneAlert } from "../broadcast/phone-alert";
import { TITLE_MAX } from "../broadcast/schemas";
import { type FieldProblem, type FieldSpec, limitsOf, type Option, toValue } from "../core/fields";
import { Field } from "../ui/fields";
import { useChanges } from "../ui/use-changes";
import { showProblem } from "../ui/show-problem";
import { messageGroup } from "./actions";
import { type CustomerGroup, GROUP_BODY_MAX, type GroupMessage } from "./schemas";

const readyMade = ["miss", "thanks", "fresh", "offer"] as const;
type Box = "title" | "body" | "link" | "amount" | "days" | "min";

/** Words to start from: people who went quiet hear something else than the best ones. */
const firstWords: Record<CustomerGroup, (typeof readyMade)[number]> = {
  best: "thanks",
  regular: "thanks",
  new: "fresh",
  sometimes: "offer",
  quiet: "miss",
  lost: "miss",
  never: "fresh",
};

/**
 * One message to everyone in a group, on their phone and under the bell, with a coupon only
 * they can use if wanted. Sending asks once more: a message cannot be taken back.
 */
export function MessageSheet({
  group,
  tag,
  name,
  people,
  mayGive,
  places,
  children,
}: {
  group: CustomerGroup | null;
  tag: string | null;
  name: string;
  people: number;
  /** Coupons belong to the promotions desk. */
  mayGive: boolean;
  places: Option[];
  children: ReactNode;
}) {
  const t = useTranslations("admin");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button onClick={() => setOpen(true)}>{children}</Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("crm.groups.message")}</SheetTitle>
            <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
              <Users aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              <span dir="auto" className="truncate">
                {name}
              </span>
              <span className="num shrink-0">
                {" · "}
                {t("crm.groups.count", { count: people })}
              </span>
            </p>
          </SheetHeader>
          <MessageForm
            group={group}
            tag={tag}
            name={name}
            people={people}
            mayGive={mayGive}
            places={places}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function MessageForm({
  group,
  tag,
  name,
  people,
  mayGive,
  places,
  onDone,
}: {
  group: CustomerGroup | null;
  tag: string | null;
  name: string;
  people: number;
  mayGive: boolean;
  places: Option[];
  onDone: () => void;
}) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const start = group ? firstWords[group] : "offer";
  const [values, setValues] = useState<Record<Box, string>>({
    title: t(`crm.groups.ready.${start}.title`),
    body: t(`crm.groups.ready.${start}.body`),
    link: "/",
    amount: "50",
    days: "7",
    min: "500",
  });
  const [gift, setGift] = useState(false);
  const [problems, setProblems] = useState<Partial<Record<Box, FieldProblem>>>({});
  const [asking, setAsking] = useState<GroupMessage | null>(null);
  const [pending, setPending] = useState(false);

  const specs = {
    title: {
      kind: "text",
      name: "title",
      label: t("broadcast.titleLabel"),
      max: TITLE_MAX,
      required: true,
    },
    body: {
      kind: "long",
      name: "body",
      label: t("broadcast.bodyLabel"),
      max: GROUP_BODY_MAX,
      rows: 4,
      required: true,
    },
    link: {
      kind: "link",
      name: "link",
      label: t("broadcast.linkLabel"),
      places,
      none: t("places.none"),
      inApp: true,
    },
    amount: {
      kind: "rupees",
      name: "amount",
      label: t("crm.groups.coupon.amount"),
      required: true,
      half: true,
    },
    days: {
      kind: "number",
      name: "days",
      label: t("crm.groups.coupon.days"),
      min: 1,
      max: 180,
      suffix: t("units.days"),
      required: true,
      half: true,
    },
    min: {
      kind: "rupees",
      name: "min",
      label: t("crm.groups.coupon.min"),
      required: true,
    },
  } satisfies Record<Box, FieldSpec>;

  const check = (): GroupMessage | null => {
    const wrong: Partial<Record<Box, FieldProblem>> = {};
    const value = (box: Box) => {
      const answer = toValue(specs[box], values[box]);
      if (!answer.ok) wrong[box] = answer.problem;
      return answer.ok ? answer.value : null;
    };
    const words = (box: Box) => {
      const answer = value(box);
      return typeof answer === "string" ? answer : null;
    };
    const number = (box: Box) => {
      const answer = value(box);
      return typeof answer === "number" ? answer : 0;
    };
    const message: GroupMessage = {
      group,
      tag,
      title: words("title") ?? "",
      body: words("body") ?? "",
      link: words("link"),
      coupon: gift
        ? { amount_paisa: number("amount"), days: number("days"), min_order_paisa: number("min") }
        : null,
    };
    // The smallest coupon the shop accepts is Rs 10 (giftSchema and private.make_gift).
    if (message.coupon && !wrong.amount && message.coupon.amount_paisa < 1000) wrong.amount = "low";
    setProblems(wrong);
    return Object.keys(wrong).length === 0 ? message : null;
  };

  const send = async () => {
    if (!asking) return;
    setPending(true);
    const answer = await messageGroup(asking).catch(() => null);
    setPending(false);
    setAsking(null);
    if (!answer?.ok) {
      haptic("warning");
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    haptic("success");
    toast.success(t("broadcast.sent", { sent: answer.sent, push: answer.push }), {
      description: answer.code
        ? t("crm.groups.coupon.made", { code: `\u2066${answer.code}\u2069` })
        : undefined,
    });
    onDone();
  };

  const box = (name: Box) => {
    const problem = problems[name];
    const long = name === "title" || name === "body";
    return (
      <Field
        key={name}
        spec={specs[name]}
        value={values[name]}
        disabled={pending}
        onChange={(value) => {
          setValues((now) => ({ ...now, [name]: typeof value === "string" ? value : "" }));
          setProblems((now) => ({ ...now, [name]: undefined }));
        }}
        problem={problem ? t(`form.problems.${problem}`, limitsOf(specs[name])) : null}
        corner={
          long ? (
            <span className="num text-sm text-muted">
              {`${values[name].length}/${name === "title" ? TITLE_MAX : GROUP_BODY_MAX}`}
            </span>
          ) : undefined
        }
      />
    );
  };

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        const message = check();
        if (message) setAsking(message);
        else showProblem(event.currentTarget);
      }}
    >
      <SheetBody className="flex flex-col gap-6">
        <PhoneAlert
          title={values.title || t("broadcast.titlePlaceholder")}
          body={values.body || t("broadcast.bodyPlaceholder")}
          className="border border-border"
        />
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink">{t("broadcast.readyLabel")}</p>
          <div className="flex flex-wrap gap-2">
            {readyMade.map((id) => (
              <Button
                key={id}
                variant="soft"
                size="sm"
                disabled={pending}
                onClick={() =>
                  setValues((now) => ({
                    ...now,
                    title: t(`crm.groups.ready.${id}.title`),
                    body: t(`crm.groups.ready.${id}.body`),
                  }))
                }
              >
                {t(`crm.groups.ready.${id}.label`)}
              </Button>
            ))}
          </div>
        </div>
        {box("title")}
        {box("body")}
        {box("link")}
        {mayGive ? (
          <div className="rounded-lg border border-border">
            <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3.5 py-2.5">
              <Ticket aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-ink">
                  {t("crm.groups.coupon.title")}
                </span>
                <span className="block text-sm text-pretty text-muted">
                  {t("crm.groups.coupon.hint")}
                </span>
              </span>
              <Switch checked={gift} onCheckedChange={setGift} disabled={pending} />
            </label>
            {gift ? (
              <div className="grid grid-cols-2 gap-4 border-t border-border p-3.5">
                {box("amount")}
                {box("days")}
                {box("min")}
              </div>
            ) : null}
          </div>
        ) : null}
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3">
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
          <BellRing aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          {t("crm.groups.count", { count: people })}
        </p>
        <Button type="submit" loading={pending} className="min-w-32">
          <Send aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
          {t("broadcast.send")}
        </Button>
      </div>
      <Dialog open={asking !== null} onOpenChange={(next) => (next ? null : setAsking(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("broadcast.confirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("crm.groups.confirm", { name: `\u2068${name}\u2069`, people })}
              {asking?.coupon
                ? ` ${t("crm.groups.coupon.confirm", {
                    amount: `\u2068${formatRs(asking.coupon.amount_paisa)}\u2069`,
                    most: `\u2068${formatRs(asking.coupon.amount_paisa * people)}\u2069`,
                  })}`
                : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              {t("broadcast.cancel")}
            </Button>
            <Button loading={pending} onClick={() => void send()}>
              {t("broadcast.confirmSend")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
