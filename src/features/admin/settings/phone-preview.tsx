"use client";

import { cn } from "cn";
import {
  BadgePercent,
  CircleAlert,
  Info,
  Megaphone,
  PauseCircle,
  Search,
  Wrench,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { SegmentChoice } from "../ui/segments";
import { useDraft } from "./draft";
import { type Tongue, tongueOf, tongues } from "./tongues";

const order: Record<Tongue, readonly Tongue[]> = {
  en: ["en", "rl", "ur"],
  ur: ["ur", "rl", "en"],
  rl: ["rl", "en", "ur"],
};

/** How each part of the home screen looks from far away. */
const shapes: Record<string, "wide" | "circles" | "cards" | "chips" | "tiles" | "rows"> = {
  banners: "wide",
  categories: "circles",
  spotlights: "wide",
  moment: "chips",
  buy_again: "cards",
  deals: "cards",
  aisles: "tiles",
  brands: "circles",
  dukans: "rows",
  more_aisles: "tiles",
  grow: "wide",
};

/**
 * The customer's phone as it will look: it follows the draft, so an announcement, a pause or a
 * new order of the home screen can be seen before anybody else sees it.
 */
export function PhonePreview({ className }: { className?: string }) {
  const t = useTranslations("admin.settings");
  const platform = useTranslations("platform");
  const draft = useDraft();
  const [tongue, setTongue] = useState<Tongue>(tongueOf(useLocale()));

  const words = (group: string, base: string): string | null => {
    for (const option of order[tongue]) {
      const text = draft.read(group, `${base}_${option}`);
      if (typeof text === "string" && text.trim() !== "") return text.trim();
    }
    return null;
  };
  const on = (group: string, field: string) => draft.read(group, field) === true;

  const closed = on("maintenance", "on");
  const announcement = on("announcement", "on") ? words("announcement", "text") : null;
  const tone = draft.read("announcement", "tone");
  const sections = draft.read("home", "sections");
  const parts = Array.isArray(sections) ? sections.filter((part) => !part.startsWith("-")) : [];
  const names = draft.groups.home?.specs.find((spec) => spec.name === "sections");
  const label = (id: string) =>
    names?.kind === "sections"
      ? (names.options.find((option) => option.value === id)?.label ?? id)
      : id;

  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <SegmentChoice
        label={t("previewLanguage")}
        value={tongue}
        onChange={setTongue}
        options={tongues.map((option) => ({ value: option, label: t(`tongues.${option}`) }))}
      />
      <div
        role="img"
        aria-label={t("previewLabel")}
        className="solid w-full max-w-[292px] rounded-[46px] bg-ink p-2.5 shadow-float dark:bg-canvas"
      >
        <div className="relative flex h-[560px] flex-col overflow-hidden rounded-[37px] bg-canvas">
          <div className="flex justify-center pt-2.5 pb-1.5">
            <span className="h-[18px] w-20 rounded-full bg-ink dark:bg-border-strong" />
          </div>
          {closed ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 text-center">
              <span className="flex size-14 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
                <Wrench className="size-6" strokeWidth={1.75} />
              </span>
              <p className="font-heading text-lg font-bold text-ink">
                {platform("maintenanceTitle")}
              </p>
              <p className="text-sm text-pretty text-muted" dir="auto">
                {words("maintenance", "message") ?? platform("maintenanceBody")}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 px-3.5 pb-2.5">
                <LogoMark className="size-7" />
                <span className="flex h-8 flex-1 items-center gap-1.5 rounded-full border border-border-strong/40 bg-surface px-3 text-xs text-muted">
                  <Search className="size-3.5" strokeWidth={1.75} />
                  {t("previewSearch")}
                </span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-3.5">
                {on("ordering", "customer_orders") ? null : (
                  <div className="flex items-start gap-2 rounded-md bg-awning-soft p-2.5 text-xs text-awning-ink">
                    <PauseCircle className="size-4 shrink-0" strokeWidth={1.75} />
                    <span dir="auto">
                      <span className="block font-semibold">{platform("paused.customer")}</span>
                      {words("ordering", "message") ?? platform("pausedBody")}
                    </span>
                  </div>
                )}
                {announcement ? (
                  <div
                    className={cn(
                      "flex items-start gap-2 rounded-md p-2.5 text-xs font-semibold",
                      tone === "offer"
                        ? "bg-awning-soft text-awning-ink"
                        : tone === "warning"
                          ? "bg-danger-soft text-danger-ink"
                          : "bg-primary-soft text-primary-strong",
                    )}
                  >
                    {tone === "offer" ? (
                      <BadgePercent className="size-4 shrink-0" strokeWidth={1.75} />
                    ) : tone === "warning" ? (
                      <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} />
                    ) : draft.read("announcement", "link") ? (
                      <Megaphone className="size-4 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <Info className="size-4 shrink-0" strokeWidth={1.75} />
                    )}
                    <span dir="auto" className="min-w-0 break-words">
                      {announcement}
                    </span>
                  </div>
                ) : null}
                {parts.map((id) => (
                  <Shape key={id} label={label(id)} shape={shapes[id] ?? "cards"} />
                ))}
              </div>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-canvas to-transparent" />
            </>
          )}
        </div>
      </div>
      <p className="max-w-[292px] text-center text-sm text-muted">{t("previewHint")}</p>
    </div>
  );
}

function Shape({
  label,
  shape,
}: {
  label: string;
  shape: "wide" | "circles" | "cards" | "chips" | "tiles" | "rows";
}) {
  const block = "rounded-[10px] bg-subtle-strong";
  const name = (
    <p className="truncate text-xs font-semibold text-ink" dir="auto">
      {label}
    </p>
  );
  if (shape === "wide") {
    return (
      <div className="flex h-[76px] shrink-0 items-end rounded-[14px] bg-forest p-3 text-on-forest">
        <p className="truncate text-xs font-semibold" dir="auto">
          {label}
        </p>
      </div>
    );
  }
  return (
    <div className="grid shrink-0 gap-1.5">
      {name}
      <div className="flex gap-2 overflow-hidden">
        {shape === "circles"
          ? [0, 1, 2, 3, 4].map((key) => (
              <span key={key} className="size-10 shrink-0 rounded-full bg-subtle-strong" />
            ))
          : shape === "chips"
            ? [0, 1, 2].map((key) => (
                <span key={key} className="h-7 w-20 shrink-0 rounded-full bg-subtle-strong" />
              ))
            : shape === "tiles"
              ? [0, 1, 2].map((key) => <span key={key} className={cn(block, "h-14 flex-1")} />)
              : shape === "rows"
                ? [0, 1].map((key) => (
                    <span key={key} className={cn(block, "h-12 w-40 shrink-0")} />
                  ))
                : [0, 1, 2].map((key) => (
                    <span key={key} className={cn(block, "h-[72px] w-[74px] shrink-0")} />
                  ))}
      </div>
    </div>
  );
}
