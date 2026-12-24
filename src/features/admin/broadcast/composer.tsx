"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BellRing,
  Globe,
  type LucideIcon,
  Send,
  ShoppingBag,
  Store,
  UserRound,
  Users,
  Warehouse,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { haptic } from "@/lib/haptics";
import { type FieldProblem, type FieldSpec, type Option, toValue } from "../core/fields";
import type { AdminErrorKey } from "../core/types";
import { Field } from "../ui/fields";
import { LaterButton } from "../ui/later-button";
import { Panel } from "../ui/panel";
import { getReach, planMessage, sendMessage } from "./actions";
import { type Audience, audiences, BODY_MAX, type Message, TITLE_MAX } from "./schemas";

export type Draft = {
  audience: Audience;
  phone: string;
  title: string;
  body: string;
  link: string;
};

const readyMade = ["offer", "coupon", "holiday", "update"] as const;

const audienceIcons: Record<Audience, LucideIcon> = {
  customers: ShoppingBag,
  dukandars: Store,
  distributors: Warehouse,
  everyone: Globe,
  one: UserRound,
};

/**
 * Write a message, see how it looks on a phone and how many people it reaches, then send it now
 * or at a time. Sending asks once more, because a message cannot be taken back.
 */
export function Composer({
  start,
  places,
}: {
  start: Draft;
  /** What can open, for each group: their screens are different. */
  places: Record<Audience, Option[]>;
}) {
  const t = useTranslations("admin");
  const [draft, setDraft] = useState(start);
  const [problems, setProblems] = useState<Partial<Record<keyof Draft, FieldProblem>>>({});
  const [asking, setAsking] = useState<Message | null>(null);
  const [busy, startSending] = useTransition();
  const { audience } = draft;
  const set = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setProblems({});
  };

  const reach = useQuery({
    queryKey: ["admin", "broadcast-reach", audience],
    queryFn: () => (audience === "one" ? null : getReach(audience)),
    enabled: audience !== "one",
    staleTime: 60_000,
  });

  const specs = {
    phone: {
      kind: "phone",
      name: "phone",
      label: t("broadcast.phone"),
      hint: t("broadcast.phoneHint"),
      required: true,
    },
    title: {
      kind: "text",
      name: "title",
      label: t("broadcast.titleLabel"),
      max: TITLE_MAX,
      placeholder: t("broadcast.titlePlaceholder"),
      required: true,
    },
    body: {
      kind: "long",
      name: "body",
      label: t("broadcast.bodyLabel"),
      max: BODY_MAX,
      rows: 4,
      required: true,
    },
    link: {
      kind: "link",
      name: "link",
      label: t("broadcast.linkLabel"),
      places: places[audience],
      none: t("places.none"),
      inApp: true,
    },
  } satisfies Record<string, FieldSpec>;

  /** The message when every box is right; otherwise the boxes say what is wrong. */
  const check = (): Message | null => {
    const wrong: Partial<Record<keyof Draft, FieldProblem>> = {};
    const value = (name: keyof typeof specs): string | null => {
      const answer = toValue(specs[name], draft[name]);
      if (!answer.ok) wrong[name] = answer.problem;
      return answer.ok && typeof answer.value === "string" ? answer.value : null;
    };
    const message: Message = {
      audience,
      phone: audience === "one" ? value("phone") : null,
      title: value("title") ?? "",
      body: value("body") ?? "",
      link: value("link"),
    };
    setProblems(wrong);
    return Object.keys(wrong).length === 0 ? message : null;
  };

  const refused = (error: AdminErrorKey) => {
    haptic("warning");
    toast.error(t(`errors.${error}`));
  };
  const clear = () => setDraft((current) => ({ ...current, title: "", body: "", link: "" }));

  const send = () =>
    startSending(async () => {
      if (!asking) return;
      const answer = await sendMessage(asking).catch(() => null);
      setAsking(null);
      if (!answer?.ok) return refused(answer?.error ?? "generic");
      haptic("success");
      toast.success(t("broadcast.sent", { sent: answer.sent, push: answer.push }));
      clear();
    });

  const plan = (at: string) => {
    const message = check();
    if (!message) return;
    startSending(async () => {
      const answer = await planMessage(message, at).catch(() => null);
      if (!answer?.ok) return refused(answer?.error ?? "generic");
      toast.success(t("saved.planned"));
      clear();
    });
  };

  const box = (name: keyof typeof specs) => (
    <Field
      spec={specs[name]}
      value={draft[name]}
      onChange={(value) => set({ [name]: typeof value === "string" ? value : "" })}
      problem={problemOf(name)}
      disabled={busy}
      corner={
        name === "title" || name === "body" ? (
          <span className="num text-sm text-muted">
            {`${draft[name].length}/${name === "title" ? TITLE_MAX : BODY_MAX}`}
          </span>
        ) : undefined
      }
    />
  );
  const problemOf = (name: keyof Draft) => {
    const problem = problems[name];
    return problem ? t(`form.problems.${problem}`, { min: "0", max: "0" }) : null;
  };

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Panel icon={BellRing} colour="green" title={t("broadcast.write")}>
        <div className="flex flex-col gap-5">
          <fieldset className="flex min-w-0 flex-col gap-2" disabled={busy}>
            <legend className="mb-2 text-sm font-semibold text-ink">{t("broadcast.to")}</legend>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {audiences.map((value) => {
                const Icon = audienceIcons[value];
                return (
                  <label
                    key={value}
                    className="flex min-h-20 min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-glass-line bg-glass-well px-1 py-2.5 text-center text-sm font-semibold text-ink transition-colors hover:bg-glass-hover has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-strong has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      name="audience"
                      value={value}
                      checked={value === audience}
                      onChange={() => set({ audience: value, link: "" })}
                      className="sr-only"
                    />
                    <Icon aria-hidden className="size-6 shrink-0" strokeWidth={1.75} />
                    <span className="max-w-full">{t(`broadcast.audience.${value}`)}</span>
                  </label>
                );
              })}
            </div>
            <p className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
              <Users aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              {audience === "one"
                ? t("broadcast.reachOne")
                : reach.data
                  ? t("broadcast.reach", {
                      people: reach.data.people,
                      push: reach.data.with_push,
                    })
                  : reach.isError
                    ? t("errors.generic")
                    : t("broadcast.reachLoading")}
            </p>
          </fieldset>
          {audience === "one" ? box("phone") : null}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-ink">{t("broadcast.readyLabel")}</p>
            <div className="flex flex-wrap gap-2">
              {readyMade.map((id) => (
                <Button
                  key={id}
                  variant="soft"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    set({
                      title: t(`broadcast.ready.${id}.title`),
                      body: t(`broadcast.ready.${id}.body`),
                    })
                  }
                >
                  {t(`broadcast.ready.${id}.label`)}
                </Button>
              ))}
            </div>
          </div>
          {box("title")}
          {box("body")}
          {box("link")}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <LaterButton onPick={plan} disabled={busy} />
            <Button
              loading={busy && asking === null}
              onClick={() => {
                const message = check();
                if (message) setAsking(message);
              }}
              className="min-w-36"
            >
              <Send aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
              {t("broadcast.send")}
            </Button>
          </div>
        </div>
      </Panel>

      <PhonePreview
        title={draft.title || t("broadcast.titlePlaceholder")}
        body={draft.body || t("broadcast.bodyPlaceholder")}
      />

      <Dialog open={asking !== null} onOpenChange={(open) => (open ? null : setAsking(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("broadcast.confirmTitle")}</DialogTitle>
            <DialogDescription>
              {audience === "one"
                ? t("broadcast.confirmOne", { phone: `\u2066${draft.phone}\u2069` })
                : t("broadcast.confirmGroup", {
                    audience: t(`broadcast.audience.${audience}`),
                    people: reach.data?.people ?? 0,
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              {t("broadcast.cancel")}
            </Button>
            <Button loading={busy} onClick={send}>
              {t("broadcast.confirmSend")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The message on a locked phone, as Android shows it. */
function PhonePreview({ title, body }: { title: string; body: string }) {
  const t = useTranslations("admin.broadcast");
  return (
    <figure className="grid grid-cols-1 gap-2 lg:sticky lg:top-24">
      <figcaption className="px-1 text-sm font-semibold text-muted">{t("preview")}</figcaption>
      <div className="solid rounded-[28px] bg-forest px-3 pt-10 pb-24 text-on-forest shadow-raised">
        <p
          aria-hidden
          dir="ltr"
          className="num mb-8 text-center font-heading text-5xl font-semibold ltr:tracking-tight"
        >
          {t("clock")}
        </p>
        <div className="rounded-xl bg-surface/95 p-3.5 text-ink shadow-raised">
          <p className="flex items-center gap-2 text-sm text-muted">
            <LogoMark className="size-5" />
            <span className="font-semibold text-ink">{t("sender")}</span>
            <span>· {t("now")}</span>
          </p>
          <p dir="auto" className="mt-1.5 truncate text-base font-semibold">
            {title}
          </p>
          <p dir="auto" className="line-clamp-4 text-sm text-pretty text-ink/80">
            {body}
          </p>
        </div>
      </div>
    </figure>
  );
}
