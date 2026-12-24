"use client";

import {
  Gift,
  HandCoins,
  HeartHandshake,
  type LucideIcon,
  MessageCircleWarning,
  Moon,
  Store,
  Undo2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { formatRs } from "@/lib/money";
import { DraftField, useDraft } from "../settings/draft";
import { IconTile, type TileColour } from "../ui/panel";
import type { RuleResults } from "./data";

const group = "rules";

/** Coupons for people, calls for the team and reminders for dukans, each with its own switch. */
export function AutomaticRules({ results }: { results: RuleResults }) {
  const t = useTranslations("admin.automatic");
  const gift = (rule: keyof RuleResults["gifts"]) => {
    const r = results.gifts[rule];
    return {
      now: r.now,
      facts: [
        [t("sent"), t("people", { count: r.sent })],
        [t("used"), t("orders", { count: r.used })],
        [t("sales"), formatRs(r.sales_paisa)],
        [t("cost"), formatRs(r.off_paisa)],
      ] as Fact[],
    };
  };
  const task = (rule: keyof RuleResults["tasks"]) => {
    const r = results.tasks[rule];
    return {
      now: r.now,
      facts: [
        [t("made"), t("calls", { count: r.made })],
        [t("done"), t("calls", { count: r.done })],
        [t("better"), String(r.better)],
      ] as Fact[],
    };
  };
  return (
    <>
      <Section title={t("forCustomers")}>
        <Rule field="welcome_on" icon={Gift} colour="plum" {...gift("welcome")}>
          <DraftField group={group} field="welcome_paisa" label={t("off")} />
          <DraftField group={group} field="welcome_min_paisa" label={t("smallest")} />
          <DraftField group={group} field="welcome_days" label={t("worksFor")} />
        </Rule>
        <Rule field="back_on" icon={Undo2} colour="plum" {...gift("back")}>
          <DraftField group={group} field="back_after_days" label={t("after")} />
          <DraftField group={group} field="back_paisa" label={t("off")} />
          <DraftField group={group} field="back_min_paisa" label={t("smallest")} />
          <DraftField group={group} field="back_days" label={t("worksFor")} />
        </Rule>
        <Rule field="thanks_on" icon={HeartHandshake} colour="plum" {...gift("thanks")}>
          <DraftField group={group} field="thanks_every" label={t("every")} />
          <DraftField group={group} field="thanks_paisa" label={t("off")} />
          <DraftField group={group} field="thanks_min_paisa" label={t("smallest")} />
          <DraftField group={group} field="thanks_days" label={t("worksFor")} />
        </Rule>
      </Section>
      <Section title={t("forTeam")}>
        <Rule field="dukan_new_on" icon={Store} colour="ocean" {...task("dukan_new")}>
          <DraftField group={group} field="dukan_new_days" label={t("after")} />
        </Rule>
        <Rule field="dukan_quiet_on" icon={Moon} colour="ocean" {...task("dukan_quiet")}>
          <DraftField group={group} field="dukan_quiet_days" label={t("after")} />
        </Rule>
        <Rule field="review_on" icon={MessageCircleWarning} colour="brick" {...task("review_bad")}>
          <DraftField group={group} field="review_stars" label={t("starsOrFewer")} />
        </Rule>
      </Section>
      <Section title={t("forDukans")}>
        <Rule
          field="dues_on"
          icon={HandCoins}
          colour="teal"
          now={results.dues.now}
          facts={[
            [t("sent"), t("reminders", { count: results.dues.sent })],
            [t("dukans"), String(results.dues.dukans)],
            [t("paidAfter"), formatRs(results.dues.paid_paisa)],
          ]}
        >
          <DraftField group={group} field="dues_over_paisa" label={t("owesMore")} />
          <DraftField group={group} field="dues_every_days" label={t("atMostEvery")} />
        </Rule>
      </Section>
    </>
  );
}

type Fact = [label: string, value: string];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="px-1 font-heading text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** One rule: what it does in a sentence, its switch, its numbers while on, and what came of it. */
function Rule({
  field,
  icon,
  colour,
  now,
  facts,
  children,
}: {
  field:
    | "welcome_on"
    | "back_on"
    | "thanks_on"
    | "dukan_new_on"
    | "dukan_quiet_on"
    | "review_on"
    | "dues_on";
  icon: LucideIcon;
  colour: TileColour;
  now: number;
  facts: Fact[];
  children: ReactNode;
}) {
  const t = useTranslations("admin.automatic");
  const labels = useTranslations("admin.settings.fields.rules");
  const draft = useDraft();
  const on = draft.read(group, field) === true;
  const id = `rule-${field}`;
  return (
    <div
      id={field.replace("_on", "")}
      data-draft={`${group}.${field}`}
      className="glass-panel scroll-mt-24 rounded-xl"
    >
      <div className="flex min-h-16 items-center gap-3 px-4 py-3.5 lg:px-5">
        <IconTile icon={icon} colour={colour} />
        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-heading text-base font-semibold text-ink">
            {labels(field)}
          </span>
          <span className="block text-sm text-pretty text-muted">{t(`what.${field}`)}</span>
        </label>
        <Switch
          id={id}
          checked={on}
          disabled={!draft.groups[group]?.canEdit || draft.pending}
          onCheckedChange={(value) => draft.set(group, field, value)}
        />
      </div>
      {on ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 border-t border-glass-line px-4 py-4 *:col-span-1 lg:grid-cols-4 lg:gap-x-4 lg:px-5">
          {children}
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-glass-line px-4 py-3 sm:grid-cols-3 lg:grid-cols-5 lg:px-5">
        <div>
          <dt className="text-xs text-muted">{t("now")}</dt>
          <dd className="num text-base font-semibold text-ink">{now}</dd>
        </div>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="num text-base font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
