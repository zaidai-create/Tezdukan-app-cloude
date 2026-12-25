"use client";

import { cn } from "cn";
import { BellRing, CircleX, Clock3, type LucideIcon, ShoppingBag, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatTime } from "@/lib/format";
import { toValue } from "../core/fields";
import { DraftField, DraftSwitch, useDraft } from "../settings/draft";
import { IconTile, Panel } from "../ui/panel";

/** How long each step may take, and what happens by itself when it takes longer. */
export function LiveRules() {
  const t = useTranslations("admin.live.rules");
  return (
    <>
      <Panel id="times" icon={Clock3} colour="amber" title={t("clock")} hint={t("clockHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <DraftField group="speed" field="accept_minutes" />
          <DraftField group="speed" field="pack_minutes" />
          <DraftField group="speed" field="road_minutes" />
        </div>
      </Panel>
      <Panel id="late" icon={BellRing} colour="ocean" title={t("late")} hint={t("lateHint")} flush>
        <div className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
          <DraftSwitch
            group="speed"
            field="remind_dukan"
            tile={<IconTile icon={BellRing} colour="amber" size="sm" />}
          />
          <DraftSwitch
            group="speed"
            field="tell_team"
            tile={<IconTile icon={Users} colour="teal" size="sm" />}
          />
        </div>
      </Panel>
      <Panel id="missed" icon={CircleX} colour="brick" title={t("missed")} hint={t("missedHint")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DraftField group="speed" field="cancel_minutes" />
          <DraftField group="speed" field="pause_after" />
        </div>
        <Example />
      </Panel>
    </>
  );
}

/** What the numbers above mean for one order in the evening, before anything is saved. */
function Example() {
  const t = useTranslations("admin.live.rules");
  const draft = useDraft();
  const number = (field: string): number | null => {
    const spec = draft.groups.speed?.specs.find((item) => item.name === field);
    const value = spec ? toValue(spec, draft.read("speed", field)) : null;
    return value?.ok && typeof value.value === "number" ? value.value : null;
  };
  const on = (field: string) => draft.read("speed", field) === true;
  const [accept, cancel] = [number("accept_minutes"), number("cancel_minutes")];
  if (accept === null) return null;
  const at = (minutes: number) =>
    formatTime(new Date(Date.UTC(2026, 0, 1, 13, 0) + minutes * 60_000).toISOString());
  const steps: { key: string; icon: LucideIcon; minutes: number; text: string; tone: string }[] = [
    {
      key: "placed",
      icon: ShoppingBag,
      minutes: 0,
      text: t("steps.placed"),
      tone: "bg-primary-soft text-primary-strong",
    },
  ];
  if (on("remind_dukan") && accept >= 4) {
    steps.push({
      key: "remind",
      icon: BellRing,
      minutes: Math.ceil(accept / 2),
      text: t("steps.remind"),
      tone: "bg-awning-soft text-awning-ink",
    });
  }
  steps.push({
    key: "late",
    icon: Clock3,
    minutes: accept,
    text: t(on("tell_team") ? "steps.late" : "steps.lateQuiet"),
    tone: "bg-danger-soft text-danger-ink",
  });
  if (cancel !== null && cancel > accept) {
    steps.push({
      key: "cancel",
      icon: CircleX,
      minutes: cancel,
      text: t("steps.cancel"),
      tone: "bg-danger-soft text-danger-ink",
    });
  }
  return (
    <div className="mt-5 border-t border-glass-line pt-4">
      <p className="num text-base font-semibold text-ink">
        {t("example", { start: `\u2066${at(0)}\u2069` })}
      </p>
      <ol className="mt-3 flex flex-col gap-3 md:flex-row md:gap-4">
        {steps.map((step) => (
          <li key={step.key} className="flex min-w-0 flex-1 items-center gap-3 md:items-start">
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full",
                step.tone,
              )}
            >
              <step.icon aria-hidden className="size-5" strokeWidth={1.75} />
            </span>
            <span className="min-w-0">
              <bdi dir="ltr" className="num block text-base font-semibold text-ink">
                {at(step.minutes)}
              </bdi>
              <span className="block text-sm text-pretty text-muted">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
