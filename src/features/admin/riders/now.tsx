"use client";

import { cn } from "cn";
import { Bike, House, Phone, Store, TriangleAlert, UserRoundPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import type { MapPoint } from "@/components/maps/base";
import { type MapLine, type MapMarker, PointsMap } from "@/components/maps/points-map";
import { initialsOf } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { telHref } from "@/lib/contact";
import { formatRs } from "@/lib/money";
import { Ago } from "../ui/ago";
import { NothingHere } from "../ui/list";
import { GiveSheet } from "./give-sheet";
import type { Job, Rider } from "./schemas";
import { problemWord } from "./problem";
import { jobTone } from "./status";

const placeOf = (place: { lat: number | null; lng: number | null }): MapPoint | null =>
  place.lat === null || place.lng === null ? null : { lat: place.lat, lng: place.lng };

/** Places older than this say where somebody was, not where they are. */
const FRESH_MS = 5 * 60_000;

function RiderFace({ name, busy, old }: { name: string; busy: boolean; old: boolean }) {
  return (
    <span
      className={cn(
        "relative flex size-11 items-center justify-center rounded-full border-2 border-surface text-sm font-bold shadow-raised",
        busy ? "bg-awning text-on-awning" : "bg-primary text-on-action",
        old && "opacity-60",
      )}
    >
      {initialsOf(name)}
      <span className="absolute -end-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-ink text-canvas">
        <Bike aria-hidden className="size-3" strokeWidth={2} />
      </span>
    </span>
  );
}

const Spot = ({ shop, wanted }: { shop: boolean; wanted: boolean }) => {
  const Icon = shop ? Store : House;
  return (
    <span
      className={cn(
        "flex items-center justify-center rounded-full border-2 border-surface shadow-card",
        shop ? "size-9" : "size-7",
        wanted ? "bg-danger text-on-danger" : "bg-surface text-ink",
      )}
    >
      <Icon aria-hidden className={shop ? "size-5" : "size-4"} strokeWidth={2} />
    </span>
  );
};

/** Riders on duty on a map, beside the orders they carry and those nobody carries yet. */
export function RidersNow({
  jobs,
  riders,
  now,
  centre,
  mayGive,
}: {
  jobs: Job[];
  riders: Rider[];
  now: number;
  centre: MapPoint;
  mayGive: boolean;
}) {
  const t = useTranslations("admin");
  const [chosen, setChosen] = useState<string | null>(null);

  const { markers, lines } = useMemo(() => {
    const markers: MapMarker[] = [];
    const lines: MapLine[] = [];
    const shops = new Set<string>();
    const places = new Map<string, MapPoint>();
    for (const rider of riders) {
      const place = rider.on_duty ? placeOf(rider) : null;
      if (!place) continue;
      places.set(rider.id, place);
      markers.push({
        id: `rider:${rider.id}`,
        ...place,
        label: rider.name,
        rank: 20,
        face: (
          <RiderFace
            name={rider.name}
            busy={rider.jobs > 0}
            old={!rider.seen_at || now - Date.parse(rider.seen_at) > FRESH_MS}
          />
        ),
      });
    }
    for (const job of jobs) {
      const shop = placeOf(job.shop);
      const door = placeOf(job.to);
      const from = job.rider ? places.get(job.rider.id) : undefined;
      const to = job.status === "picked" ? door : shop;
      if (shop && job.status !== "picked" && !shops.has(job.shop.id)) {
        shops.add(job.shop.id);
        markers.push({
          id: `shop:${job.shop.id}`,
          ...shop,
          label: job.shop.name,
          rank: 10,
          face: <Spot shop wanted={job.status === "wanted"} />,
        });
      }
      if (door && job.status === "picked") {
        markers.push({
          id: `to:${job.order_id}`,
          ...door,
          label: job.to.name || job.number,
          rank: 5,
          face: <Spot shop={false} wanted={false} />,
        });
      }
      if (from && to) {
        lines.push({
          id: job.order_id,
          from,
          to,
          className: job.status === "picked" ? "stroke-primary" : "stroke-awning-deep",
        });
      }
    }
    return { markers, lines };
  }, [jobs, riders, now]);

  // A place on the map shows its own orders; pressed again, all of them.
  const shown = jobs.filter((job) => {
    if (!chosen) return true;
    const [kind, id] = chosen.split(":");
    if (kind === "rider") return job.rider?.id === id;
    return kind === "shop" ? job.shop.id === id : job.order_id === id;
  });

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <PointsMap
        markers={markers}
        lines={lines}
        centre={centre}
        chosen={chosen}
        onChoose={(id) => setChosen((was) => (was === id ? null : id))}
        label={t("riders.mapLabel")}
        className="h-[42svh] rounded-xl shadow-card ring-1 ring-glass-line lg:sticky lg:top-24 lg:h-[calc(100svh-19rem)] lg:min-h-96"
      />
      {shown.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Bike}
            title={chosen ? t("riders.noJobsHere") : t("riders.noJobs")}
            hint={chosen ? undefined : t("riders.noJobsHint")}
          />
        </div>
      ) : (
        <ul aria-label={t("riders.jobsTitle")} className="flex min-w-0 flex-col gap-2">
          {shown.map((job) => (
            <JobCard key={job.order_id} job={job} mayGive={mayGive} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** When the present step began. */
const sinceOf = (job: Job) =>
  (job.status === "picked"
    ? job.picked_at
    : job.status === "going"
      ? job.going_at
      : job.given_at) ?? job.asked_at;

function JobCard({ job, mayGive }: { job: Job; mayGive: boolean }) {
  const t = useTranslations("admin.riders");
  const reasons = useTranslations("notifications.events.riderReasons");
  const call = telHref(job.rider?.phone ?? job.shop.phone);
  return (
    <li className="glass-panel relative flex flex-col gap-2 rounded-lg p-3.5 pb-2 transition-shadow duration-150 has-[a[data-card]:hover]:shadow-raised">
      <div className="flex items-start gap-2">
        <Link
          href={`/admin/orders/customer/${job.order_id}`}
          data-card=""
          className="min-w-0 flex-1 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <span dir="auto" className="line-clamp-2 match-parent text-base font-semibold text-ink">
            {job.shop.name}
          </span>
        </Link>
        <StatusBadge tone={jobTone[job.status]}>{t(`job.${job.status}`)}</StatusBadge>
      </div>
      <p className="-mt-2 flex min-w-0 text-sm text-muted">
        <bdi className="num shrink-0">{job.number}</bdi>
        <span className="shrink-0 px-1">·</span>
        <Ago value={sinceOf(job)} className="min-w-0 truncate" />
      </p>
      <p className="num flex min-w-0 items-baseline gap-2 text-sm">
        <span dir="auto" className="min-w-0 flex-1 truncate match-parent text-ink">
          {job.to.name || job.to.text}
        </span>
        <span className="shrink-0 font-semibold text-ink">
          {job.cod ? t("cash", { amount: formatRs(job.total_paisa) }) : t("paidOnline")}
        </span>
      </p>
      {job.problem ? (
        <p className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
          <span dir="auto" className="min-w-0 break-words">
            {problemWord(reasons, job.problem)}
          </span>
        </p>
      ) : null}
      {job.refused > 0 && job.status === "wanted" ? (
        <p className="text-sm text-awning-ink">{t("refusedBy", { count: job.refused })}</p>
      ) : null}
      <div className="relative z-10 -mx-2 flex min-h-12 items-center gap-1 border-t border-glass-line pt-1">
        {call ? (
          <a
            href={call}
            aria-label={t("callOne", { name: job.rider?.name ?? job.shop.name })}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Phone aria-hidden className="size-5" strokeWidth={1.75} />
          </a>
        ) : null}
        <span dir="auto" className="min-w-0 flex-1 truncate match-parent text-sm text-ink">
          {job.rider?.name}
        </span>
        {mayGive && job.status !== "picked" ? (
          <GiveSheet
            order={{ id: job.order_id, number: job.number, shop: job.shop.name }}
            current={job.rider?.id}
            hasJob
            variant={job.status === "wanted" ? "primary" : "ghost"}
          >
            <UserRoundPlus aria-hidden strokeWidth={1.75} />
            {job.rider ? t("change") : t("give.short")}
          </GiveSheet>
        ) : null}
      </div>
    </li>
  );
}
