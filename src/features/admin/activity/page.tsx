import { ChevronRight, History, X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { businessDay, formatDate } from "@/lib/format";
import { type AdminAccess, getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, idOf, oneOf, type Params, type SearchParams } from "../core/params";
import { addDays, dayText } from "../core/period";
import { getTeam } from "../team/data";
import { FilterPick } from "../ui/filter-pick";
import { NothingHere } from "../ui/list";
import { AdminPage, AdminPageSkeleton } from "../ui/page";
import { Panel } from "../ui/panel";
import { Segments } from "../ui/segments";
import { type Activity, getActivity } from "./data";
import { ActivityList } from "./list";
import { ASKED, pageOfLines } from "./pages";
import { PlansTab } from "./plans";
import { getPlanned } from "./schedule";
import { SystemTab } from "./system";

const path = "/admin/activity";
const tabs = ["log", "schedule", "system"] as const;

/** Who changed what, with Undo; what is planned; and whether everything is running. */
export function ActivityPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <ActivityTabs searchParams={searchParams} />
    </Suspense>
  );
}

async function ActivityTabs({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  // Each part only for the desks the database answers.
  const mayPlan = hasDesk(
    access,
    "people",
    "delivery",
    "catalog",
    "growth",
    "control",
    "money",
    "team",
  );
  const maySystem = hasDesk(access, "control", "team");
  const open = tabs.filter((tab) => tab === "log" || (tab === "schedule" ? mayPlan : maySystem));
  const tab = open.find((item) => item === oneOf(tabs, params.tab)) ?? "log";
  const waiting = mayPlan
    ? (await getPlanned()).filter((plan) => plan.status === "waiting").length
    : 0;

  return (
    <AdminPage title={t("activity.title")} hint={t(`activity.hints.${tab}`)}>
      {open.length > 1 ? (
        <Segments
          label={t("activity.title")}
          items={open.map((item) => ({
            href: item === "log" ? path : `${path}?tab=${item}`,
            label: t(`activity.tabs.${item}`),
            active: item === tab,
            count: item === "schedule" && waiting > 0 ? waiting : undefined,
          }))}
        />
      ) : null}
      {tab === "schedule" ? (
        <PlansTab />
      ) : tab === "system" ? (
        <SystemTab />
      ) : (
        <LogTab access={access} params={params} />
      )}
    </AdminPage>
  );
}

/** Lines of one day under its name, the newest day first. */
function byDay(lines: Activity[]): [day: string, lines: Activity[]][] {
  const days = new Map<string, Activity[]>();
  for (const line of lines) {
    const day = businessDay(line.created_at);
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  return [...days];
}

async function LogTab({ access, params }: { access: AdminAccess; params: Params }) {
  const desk = access.desks.find((item) => item === first(params.desk)) ?? null;
  const by = idOf(params.by);
  const about = idOf(params.about);
  const before = z.iso.datetime({ offset: true }).safeParse(first(params.before)).data ?? null;
  const [t, found, team] = await Promise.all([
    getTranslations("admin"),
    getActivity({ desk, actor: by, entityId: about, before, limit: ASKED }),
    access.owner ? getTeam() : [],
  ]);
  const { lines, before: older } = pageOfLines(found);
  const today = businessDay();
  const nameOf = (day: string) =>
    day === today
      ? t("activity.today")
      : day === addDays(today, -1)
        ? t("activity.yesterday")
        : dayText(day);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {access.desks.length > 1 ? (
          <FilterPick
            param="desk"
            label={t("activity.desk")}
            options={access.desks.map((item) => ({
              value: item,
              label: t(`desks.${item}` as "desks.people"),
            }))}
          />
        ) : null}
        {team.length > 1 ? (
          <FilterPick
            param="by"
            label={t("activity.person")}
            options={team.map((member) => ({
              value: member.id,
              label: member.full_name || (member.phone ?? "–"),
            }))}
          />
        ) : null}
        {about ? (
          <Button asChild variant="secondary" className="rounded-full">
            <Link href={hrefWith(path, params, { about: null, before: null })}>
              {t("activity.oneThing")}
              <X aria-hidden strokeWidth={1.75} />
            </Link>
          </Button>
        ) : null}
        {before ? (
          <Button asChild variant="secondary" className="rounded-full">
            <Link href={hrefWith(path, params, { before: null })}>
              {t("activity.until", { day: formatDate(before) })}
              <X aria-hidden strokeWidth={1.75} />
            </Link>
          </Button>
        ) : null}
      </div>
      {lines.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere icon={History} title={t("activity.none")} hint={t("activity.noneHint")} />
        </div>
      ) : (
        byDay(lines).map(([day, group]) => (
          <Panel key={day} title={nameOf(day)} flush>
            <ActivityList entries={group} />
          </Panel>
        ))
      )}
      {older ? (
        <Button asChild variant="secondary" className="self-center">
          <Link href={hrefWith(path, params, { before: older })}>
            {t("activity.older")}
            <ChevronRight aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
          </Link>
        </Button>
      ) : null}
    </>
  );
}
