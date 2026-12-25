"use client";

import { cn } from "cn";
import {
  Banknote,
  Bike,
  CircleAlert,
  History,
  MapPinOff,
  Moon,
  Wallet,
  WifiOff,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/states/empty-state";
import { Switch } from "@/components/ui/switch";
import { formatDateTime, formatTime } from "@/lib/format";
import { getPosition } from "@/lib/geolocation";
import { chime } from "@/lib/chime";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { JobCard } from "./job-card";
import { useDuty, useRiderHome } from "./queries";
import type { RiderHome } from "./schemas";
import { type PlaceState, useScreenOn, useSendPlace } from "./use-place";

/** A rider's whole working day on one screen: on or off, what to do now, whose money it is. */
export function RiderToday({ initial }: { initial: RiderHome }) {
  const t = useTranslations("riders");
  const { home, isError } = useRiderHome(initial);
  const place = useSendPlace(home.on_duty);
  useScreenOn(home.jobs.some((job) => job.status !== "given"));
  useNewJobSound(home);
  const asked = home.jobs.filter((job) => job.status === "given");
  const mine = home.jobs.filter((job) => job.status !== "given");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5">
      <h1 className="font-heading text-2xl font-bold text-ink">
        {t("title", { name: home.name.split(" ")[0] ?? home.name })}
      </h1>
      {isError ? (
        <p className="flex items-center gap-2 rounded-lg bg-awning-soft px-4 py-3 text-base text-awning-ink">
          <WifiOff aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
          {t("offline")}
        </p>
      ) : null}
      {home.is_active ? (
        <Duty home={home} place={place} />
      ) : (
        <p className="flex items-start gap-3 rounded-lg bg-danger-soft p-4 text-base text-danger-ink">
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
          {t("stopped")}
        </p>
      )}
      {asked.map((job) => (
        <JobCard key={job.id} job={job} acceptMinutes={home.accept_minutes} />
      ))}
      {mine.map((job) => (
        <JobCard key={job.id} job={job} acceptMinutes={home.accept_minutes} />
      ))}
      {home.is_active && home.jobs.length === 0 ? (
        home.on_duty ? (
          <EmptyState icon={Bike} title={t("waiting")} description={t("waitingHint")} />
        ) : (
          <EmptyState icon={Moon} title={t("offTitle")} description={t("offHint")} />
        )
      ) : null}
      <Account home={home} />
      <Done home={home} />
    </div>
  );
}

/** Rings when an order arrives that was not on the screen before. */
function useNewJobSound(home: RiderHome) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = home.jobs.filter((job) => job.status === "given").map((job) => job.id);
    const known = seen.current;
    seen.current = new Set(now);
    if (known && now.some((id) => !known.has(id))) {
      chime();
      haptic("warning");
    }
  }, [home.jobs]);
}

function Duty({ home, place }: { home: RiderHome; place: PlaceState }) {
  const t = useTranslations("riders");
  const duty = useDuty();
  const [finding, setFinding] = useState(false);
  const pending = finding || duty.isPending;

  const turn = async (on: boolean) => {
    let spot: { lat: number; lng: number } | null = null;
    if (on) {
      setFinding(true);
      // The day starts without a place too; the note below then says what is missing.
      spot = await getPosition().catch(() => null);
      setFinding(false);
    }
    duty.mutate(
      { on, place: spot && { lat: spot.lat, lng: spot.lng } },
      {
        onSuccess: (answer) => {
          if (answer.ok) {
            haptic("success");
            toast.success(on ? t("dutyOn") : t("dutyOff"));
          } else {
            haptic("warning");
            toast.error(t(`errors.${answer.error}`));
          }
        },
        onError: () => toast.error(t("errors.generic")),
      },
    );
  };

  return (
    <section
      className={cn(
        "rounded-lg p-4 shadow-card transition-colors duration-200",
        home.on_duty ? "bg-aisle-green text-on-forest" : "border border-border/60 bg-surface",
      )}
    >
      <label className="flex min-h-14 cursor-pointer items-center gap-4">
        <span className="min-w-0 flex-1">
          <span className="block font-heading text-xl font-bold">
            {pending ? t("oneMoment") : home.on_duty ? t("onDuty") : t("offDuty")}
          </span>
          <span className={cn("num block text-base", !home.on_duty && "text-muted")}>
            {home.on_duty && home.duty_since
              ? t("since", { time: `\u2066${formatTime(home.duty_since)}\u2069` })
              : t("startHint")}
          </span>
        </span>
        <Switch
          checked={home.on_duty}
          disabled={pending}
          onCheckedChange={(on) => void turn(on)}
          aria-label={t("onDuty")}
          // On the green card the usual green track would be lost.
          className="scale-125 data-[state=checked]:bg-surface/30"
        />
      </label>
      {home.on_duty && (place === "denied" || place === "failed") ? (
        <p className="mt-3 flex items-start gap-2 rounded-md bg-awning-soft px-3 py-2.5 text-base text-awning-ink">
          <MapPinOff aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
          {place === "denied" ? t("placeDenied") : t("placeFailed")}
        </p>
      ) : null}
    </section>
  );
}

function Account({ home }: { home: RiderHome }) {
  const t = useTranslations("riders");
  const share =
    home.cash_limit_paisa > 0
      ? Math.min(100, Math.max(0, (home.cash_paisa / home.cash_limit_paisa) * 100))
      : 0;
  const full = home.cash_limit_paisa > 0 && home.cash_paisa >= home.cash_limit_paisa;
  return (
    <section
      aria-label={t("account")}
      className="grid grid-cols-2 divide-x divide-border/70 rounded-lg border border-border/60 bg-surface shadow-card rtl:divide-x-reverse"
    >
      <div className="min-w-0 p-4">
        <p className="flex items-center gap-2 text-base text-muted">
          <Banknote aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
          {t("cash")}
        </p>
        <p className="num mt-1 font-heading text-2xl font-bold text-ink">
          {formatRs(home.cash_paisa)}
        </p>
        {home.cash_limit_paisa > 0 ? (
          <>
            <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-subtle">
              <span
                className={cn("block h-full rounded-full", full ? "bg-danger" : "bg-awning")}
                style={{ width: `${share}%` }}
              />
            </span>
            <p className={cn("mt-1.5 text-sm", full ? "text-danger-ink" : "text-muted")}>
              {full ? t("cashFull") : t("cashLimit", { amount: formatRs(home.cash_limit_paisa) })}
            </p>
          </>
        ) : null}
      </div>
      <div className="min-w-0 p-4">
        <p className="flex items-center gap-2 text-base text-muted">
          <Wallet aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
          {t("earned")}
        </p>
        <p className="num mt-1 font-heading text-2xl font-bold text-primary-strong">
          {formatRs(home.pay_paisa)}
        </p>
        <p className="num mt-2 text-sm text-muted">
          {t("todayDone", { count: home.today.done })}
          {home.today.pay_paisa > 0 ? (
            <span className="block">
              {t("todayEarned", { amount: formatRs(home.today.pay_paisa) })}
            </span>
          ) : null}
        </p>
      </div>
    </section>
  );
}

/** What was delivered, and what changed hands with TezDukan, the newest first. */
function Done({ home }: { home: RiderHome }) {
  const t = useTranslations("riders");
  const lines = [
    ...home.done.map((job) => ({
      id: job.id,
      at: job.at,
      title: job.shop,
      about: job.number,
      amount: job.pay_paisa ?? 0,
      note:
        (job.cash_paisa ?? 0) > 0 ? t("tookCash", { amount: formatRs(job.cash_paisa ?? 0) }) : null,
    })),
    ...home.entries.map((entry) => ({
      id: entry.id,
      at: entry.at,
      title: t(`entries.${entry.kind}`),
      about: null,
      amount: entry.amount_paisa,
      note: entry.note,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 30);
  if (lines.length === 0) return null;
  return (
    <section className="rounded-lg border border-border/60 bg-surface shadow-card">
      <h2 className="flex items-center gap-2 px-4 pt-4 pb-2 font-heading text-lg font-semibold text-ink">
        <History aria-hidden className="size-5 text-muted" strokeWidth={1.75} />
        {t("history")}
      </h2>
      <ul className="flex flex-col divide-y divide-border/70">
        {lines.map((line) => (
          <li key={line.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span
                dir="auto"
                className="block truncate match-parent text-base font-semibold text-ink"
              >
                {line.title}
              </span>
              <span className="num block text-sm text-muted">
                {line.about ? <bdi>{`${line.about} · `}</bdi> : null}
                {formatDateTime(line.at)}
              </span>
              {line.note ? (
                <span dir="auto" className="num block match-parent text-sm text-muted">
                  {line.note}
                </span>
              ) : null}
            </span>
            {line.amount === 0 ? null : (
              <bdi
                dir="ltr"
                className={cn(
                  "num shrink-0 text-base font-semibold",
                  line.amount > 0 ? "text-primary-strong" : "text-ink",
                )}
              >
                {formatRs(line.amount, { signed: true })}
              </bdi>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
