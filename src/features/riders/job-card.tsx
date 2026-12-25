"use client";

import { cn } from "cn";
import {
  Banknote,
  Check,
  Hand,
  MapPin,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  Store,
  TriangleAlert,
  Volume2,
  X,
} from "lucide-react";
import { useLocale, useNow, useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/ui/status-badge";
import { localName } from "@/features/ordering/labels";
import { speechLang, type Locale } from "@/i18n/locales";
import { mapsHref, telHref } from "@/lib/contact";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { canSpeak, speak } from "@/lib/speak";
import { useMoveJob } from "./queries";
import {
  backReasons,
  problemReasons,
  type RiderJob,
  type RiderReason,
  riderReasonOf,
  type RiderStep,
} from "./schemas";

const never = () => () => {};

const km = (metres: number | null) => (metres === null ? null : (metres / 1000).toFixed(1));

/** One order: take it or not, go to the dukan, go to the door. Only the next step is big. */
export function JobCard({ job, acceptMinutes }: { job: RiderJob; acceptMinutes: number }) {
  const t = useTranslations("riders");
  const reasons = useTranslations("notifications.events.riderReasons");
  const locale = useLocale() as Locale;
  const move = useMoveJob();
  const [asking, setAsking] = useState<"back" | "problem" | "cash" | null>(null);
  const [reason, setReason] = useState<RiderReason | null>(null);
  const speaks = useSyncExternalStore(never, canSpeak, () => false);
  const step = move.variables?.step;
  const busy = (which: RiderStep) => move.isPending && step === which;

  const go = (which: RiderStep, why: RiderReason | null = null) =>
    move.mutate(
      { job: job.id, step: which, reason: why },
      {
        onSuccess: (answer) => {
          setAsking(null);
          if (answer.ok) {
            haptic("success");
            toast.success(t(`did.${which}`));
          } else {
            haptic("warning");
            toast.error(t(`errors.${answer.error}`));
          }
        },
        onError: () => toast.error(t("errors.generic")),
      },
    );

  const asked = job.status === "given";
  const picked = job.status === "picked";
  const cash = job.cash_paisa > 0;
  const area = job.shop.area
    ? localName({ name: job.shop.area, name_ur: job.shop.area_ur }, locale)
    : null;
  const problem = riderReasonOf(job.problem);
  const readOut = [
    asked ? t("newJob") : picked ? t("toDoor") : t("toShop"),
    picked ? job.to?.name : job.shop.name,
    picked ? job.to?.text : (job.shop.text ?? area),
    cash ? t("takeCash", { amount: formatRs(job.cash_paisa) }) : t("noCash"),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <section
      className={cn(
        "flex flex-col gap-4 rounded-lg border bg-surface p-4 shadow-raised",
        asked ? "animate-pop border-awning-deep" : "border-border/60",
      )}
    >
      <header className="flex items-center gap-2">
        <StatusBadge tone={asked ? "warning" : "success"} size="lg">
          {asked ? t("newJob") : picked ? t("toDoor") : t("toShop")}
        </StatusBadge>
        <bdi className="num min-w-0 flex-1 truncate text-base text-muted">{job.number}</bdi>
        {speaks ? (
          <button
            type="button"
            aria-label={t("read")}
            onClick={() => speak(readOut, speechLang[locale])}
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
          >
            <Volume2 aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        ) : null}
      </header>
      {asked && !job.by_team && job.given_at ? (
        <TimeLeft until={Date.parse(job.given_at) + acceptMinutes * 60_000} />
      ) : null}
      {picked ? null : (
        <Place
          icon="shop"
          title={job.shop.name}
          text={job.shop.text ?? area}
          about={
            asked
              ? [
                  job.away_m === null ? null : t("away", { km: km(job.away_m) ?? "" }),
                  job.trip_m === null ? null : t("trip", { km: km(job.trip_m) ?? "" }),
                ]
              : [t("items", { count: job.items }), job.packed ? t("packed") : t("notPacked")]
          }
          phone={asked ? null : job.shop.phone}
          lat={asked ? null : job.shop.lat}
          lng={asked ? null : job.shop.lng}
        />
      )}
      {job.to ? (
        <Place
          icon="door"
          title={job.to.name ?? t("customer")}
          text={job.to.text}
          about={[job.to.notes]}
          phone={job.to.phone}
          lat={picked ? job.to.lat : null}
          lng={picked ? job.to.lng : null}
          quiet={!picked}
        />
      ) : null}
      <div className="flex items-stretch gap-3">
        <p
          className={cn(
            "min-w-0 flex-1 rounded-md px-3 py-2.5",
            cash ? "bg-awning-soft text-awning-ink" : "bg-primary-soft text-primary-strong",
          )}
        >
          <span className="flex items-center gap-1.5 text-sm">
            <Banknote aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            {cash ? t("cashAtDoor") : t("noCash")}
          </span>
          {cash ? (
            <span className="num block font-heading text-2xl font-bold">
              {formatRs(job.cash_paisa)}
            </span>
          ) : null}
        </p>
        {job.pay_paisa > 0 ? (
          <p className="shrink-0 rounded-md bg-subtle px-3 py-2.5 text-ink">
            <span className="block text-sm text-muted">{t("youEarn")}</span>
            <span className="num block font-heading text-2xl font-bold">
              {formatRs(job.pay_paisa)}
            </span>
          </p>
        ) : null}
      </div>
      {job.problem ? (
        <p className="flex items-center gap-2 text-base text-danger-ink">
          <TriangleAlert aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
          {t("problemSent", { problem: problem ? reasons(problem) : job.problem })}
        </p>
      ) : null}
      {asked ? (
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="lg"
            className="px-5"
            loading={busy("refuse")}
            disabled={move.isPending}
            onClick={() => go("refuse")}
          >
            <X aria-hidden strokeWidth={1.75} />
            {t("no")}
          </Button>
          <Button
            size="lg"
            className="min-w-0 flex-1"
            loading={busy("accept")}
            disabled={move.isPending}
            onClick={() => go("accept")}
          >
            <Check aria-hidden strokeWidth={1.75} />
            {t("yes")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            block
            loading={busy(picked ? "deliver" : "pick")}
            disabled={move.isPending}
            onClick={() => (picked ? (cash ? setAsking("cash") : go("deliver")) : go("pick"))}
          >
            {picked ? (
              <PackageCheck aria-hidden strokeWidth={1.75} />
            ) : (
              <Package aria-hidden strokeWidth={1.75} />
            )}
            {picked ? t("delivered") : t("picked")}
          </Button>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              className="flex-1"
              onClick={() => {
                setReason(null);
                setAsking("problem");
              }}
            >
              <TriangleAlert aria-hidden strokeWidth={1.75} />
              {t("problem")}
            </Button>
            {picked ? null : (
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => {
                  setReason(null);
                  setAsking("back");
                }}
              >
                <Hand aria-hidden strokeWidth={1.75} />
                {t("giveBack")}
              </Button>
            )}
          </div>
        </div>
      )}

      <Sheet open={asking !== null} onOpenChange={(open) => (open ? null : setAsking(null))}>
        <SheetContent side="bottom" aria-describedby={undefined}>
          <SheetHeader>
            <SheetTitle>
              {asking === "cash"
                ? t("cashAsk", { amount: formatRs(job.cash_paisa) })
                : asking === "back"
                  ? t("backTitle")
                  : t("problemTitle")}
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-4 px-4 pb-6">
            {asking === "cash" ? (
              <>
                <p className="text-base text-muted">{t("cashAskHint")}</p>
                <Button size="lg" block loading={busy("deliver")} onClick={() => go("deliver")}>
                  <Check aria-hidden strokeWidth={1.75} />
                  {t("cashYes")}
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  block
                  onClick={() => {
                    setReason("no_money");
                    setAsking("problem");
                  }}
                >
                  {t("cashNo")}
                </Button>
              </>
            ) : (
              <>
                <ChoiceChips<RiderReason>
                  options={
                    asking === "back"
                      ? backReasons
                      : problemReasons.filter((item) =>
                          picked
                            ? item !== "shop_closed" && item !== "not_ready"
                            : !["no_answer", "wrong_address", "no_money"].includes(item),
                        )
                  }
                  value={reason}
                  onChange={setReason}
                  label={asking === "back" ? t("backTitle") : t("problemTitle")}
                  render={(item) => reasons(item)}
                />
                <p className="text-base text-muted">
                  {asking === "back" ? t("backHint") : t("problemHint")}
                </p>
                <Button
                  size="lg"
                  block
                  variant={asking === "back" ? "danger" : "primary"}
                  disabled={!reason}
                  loading={busy(asking === "back" ? "refuse" : "problem")}
                  onClick={() => go(asking === "back" ? "refuse" : "problem", reason)}
                >
                  {asking === "back" ? t("giveBack") : t("tellTeam")}
                </Button>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

/** Minutes until the next rider is asked. The database decides; this only shows it. */
function TimeLeft({ until }: { until: number }) {
  const t = useTranslations("riders");
  const now = useNow({ updateInterval: 1000 });
  const seconds = Math.max(0, Math.ceil((until - now.getTime()) / 1000));
  return (
    <p className="num text-base text-awning-ink" suppressHydrationWarning>
      {seconds === 0
        ? t("timeUp")
        : t("timeLeft", {
            time: `\u2066${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}\u2069`,
          })}
    </p>
  );
}

function Place({
  icon,
  title,
  text,
  about,
  phone,
  lat,
  lng,
  quiet = false,
}: {
  icon: "shop" | "door";
  title: string;
  text: string | null;
  about: (string | null)[];
  phone: string | null;
  lat: number | null;
  lng: number | null;
  /** The door, while the way still leads to the dukan. */
  quiet?: boolean;
}) {
  const t = useTranslations("riders");
  const tel = telHref(phone);
  const map = mapsHref(lat, lng);
  const Icon = icon === "shop" ? Store : MapPin;
  const more = about.filter((part): part is string => Boolean(part));
  const round =
    "flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong";
  return (
    <div className="flex items-start gap-3">
      <Icon
        aria-hidden
        className={cn("mt-1 size-5 shrink-0", quiet ? "text-muted" : "text-primary-strong")}
        strokeWidth={1.75}
      />
      <div className="min-w-0 flex-1">
        <p
          dir="auto"
          className={cn(
            "match-parent font-heading font-semibold break-words text-ink",
            quiet ? "text-base" : "text-lg",
          )}
        >
          {title}
        </p>
        {text ? (
          <p dir="auto" className="match-parent text-base break-words text-ink/80">
            {text}
          </p>
        ) : null}
        {more.length > 0 ? (
          <p className="num text-base break-words text-muted">{more.join(" · ")}</p>
        ) : null}
      </div>
      {tel ? (
        <a href={tel} aria-label={t("call", { name: title })} className={round}>
          <Phone aria-hidden className="size-5" strokeWidth={1.75} />
        </a>
      ) : null}
      {map ? (
        <a
          href={map}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("showWay", { name: title })}
          className={round}
        >
          <Navigation aria-hidden className="size-5" strokeWidth={1.75} />
        </a>
      ) : null}
    </div>
  );
}
