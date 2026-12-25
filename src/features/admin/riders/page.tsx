import {
  Banknote,
  Bike,
  ChevronRight,
  PackageCheck,
  Plus,
  Settings2,
  UserRoundPlus,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { areaOptions } from "../core/areas";
import { hrefWith, oneOf, type SearchParams } from "../core/params";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import type { T } from "../shops/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, ListRow, NothingHere } from "../ui/list";
import { Note } from "../ui/note";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { PhoneText } from "../ui/phone-text";
import { Segments } from "../ui/segments";
import { Stat } from "../ui/stat";
import { getRiders } from "./data";
import { riderFields } from "./fields";
import { KeepFresh } from "./keep-fresh";
import { RidersNow } from "./now";
import { RiderRules } from "./rules";
import type { Rider, Riders } from "./schemas";
import { RiderState } from "./state";

const path = "/admin/riders";
const tabs = ["now", "riders", "rules"] as const;
/** Hyderabad, where the first dukans are; only until something is on the map. */
const home = { lat: 25.396, lng: 68.3578 };

/** TezDukan's own riders: who is on duty and where, who carries what, and whose cash it is. */
export function RidersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={6} />}>
      <AllRiders searchParams={searchParams} />
    </Suspense>
  );
}

async function AllRiders({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "delivery", "orders", "money")) return <NotYourDesk />;
  const mayRun = hasDesk(access, "delivery");
  const open = tabs.filter((tab) => tab !== "rules" || mayRun);
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const tab = oneOf(open, params.tab);
  return (
    <AdminPage
      title={t("riders.title")}
      hint={t(`riders.hints.${tab}`)}
      actions={
        mayRun && tab !== "rules" ? (
          <Suspense>
            <AddRider t={t} />
          </Suspense>
        ) : null
      }
    >
      <Segments
        label={t("riders.title")}
        items={open.map((item) => ({
          href: hrefWith(path, {}, { tab: item === "now" ? null : item }),
          label: t(`riders.tabs.${item}`),
          active: item === tab,
        }))}
      />
      <Suspense key={tab} fallback={<Waiting />}>
        {tab === "rules" ? <Rules t={t} /> : <Body t={t} tab={tab} access={access} />}
      </Suspense>
    </AdminPage>
  );
}

async function AddRider({ t }: { t: T }) {
  const areas = await areaOptions();
  return (
    <EditSheet
      entity="rider"
      id={null}
      title={t("riders.add")}
      hint={t("riders.addHint")}
      groups={riderFields(t, areas)}
      values={{ vehicle: "bike" }}
      goTo={`${path}/:id`}
      later={false}
      variant="primary"
      size="md"
    >
      <Plus aria-hidden strokeWidth={1.75} />
      {t("riders.add")}
    </EditSheet>
  );
}

async function Body({ t, tab, access }: { t: T; tab: "now" | "riders"; access: AdminAccess }) {
  const data = await getRiders();
  const mayRun = hasDesk(access, "delivery");
  const { riders } = data;
  const active = riders.filter((rider) => rider.is_active);
  const cash = active.reduce((sum, rider) => sum + rider.cash_paisa, 0);
  const wanted = data.jobs.filter((job) => job.status === "wanted").length;
  return (
    <>
      <KeepFresh />
      {data.on ? null : (
        <Note
          icon={Bike}
          title={t("riders.offTitle")}
          action={
            mayRun ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`${path}?tab=rules`}>
                  <Settings2 aria-hidden strokeWidth={1.75} />
                  {t("riders.openRules")}
                </Link>
              </Button>
            ) : null
          }
        >
          {t("riders.offBody")}
        </Note>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("riders.stats.duty")}
          icon={Bike}
          colour="green"
          value={t("riders.stats.of", {
            some: formatNumber(active.filter((rider) => rider.on_duty).length),
            all: formatNumber(active.length),
          })}
        />
        <Stat
          label={t("riders.stats.wanted")}
          icon={UserRoundPlus}
          colour={wanted > 0 ? "brick" : "teal"}
          value={formatNumber(wanted)}
        />
        <Stat
          label={t("riders.stats.cash")}
          icon={Banknote}
          colour="amber"
          value={formatRs(cash)}
          href={`${path}?tab=riders`}
        />
        <Stat
          label={t("riders.stats.done")}
          icon={PackageCheck}
          colour="ocean"
          value={formatNumber(data.today)}
        />
      </div>
      {tab === "now" ? (
        <RidersNow
          jobs={data.jobs}
          riders={riders}
          now={data.now}
          centre={home}
          mayGive={hasDesk(access, "delivery", "orders")}
        />
      ) : (
        <RiderList t={t} riders={riders} limit={data.cash_limit_paisa} mayAdd={mayRun} />
      )}
    </>
  );
}

const columns = "lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_minmax(0,1fr)_8rem_8rem_1.25rem]";

function RiderList({
  t,
  riders,
  limit,
  mayAdd,
}: {
  t: T;
  riders: Riders["riders"];
  limit: number;
  mayAdd: boolean;
}) {
  if (riders.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={Bike}
          title={t("riders.none")}
          hint={t("riders.noneHint")}
          action={
            mayAdd ? (
              <Suspense>
                <AddRider t={t} />
              </Suspense>
            ) : undefined
          }
        />
      </div>
    );
  }
  return (
    <ListPanel
      label={t("riders.title")}
      columns={columns}
      titles={[
        { label: t("riders.columns.rider") },
        { label: t("riders.columns.now") },
        { label: t("riders.columns.month") },
        { label: t("riders.columns.cash"), end: true },
        { label: t("riders.columns.owed"), end: true },
        { label: "" },
      ]}
    >
      {riders.map((rider) => (
        <RiderRow key={rider.id} t={t} rider={rider} limit={limit} />
      ))}
    </ListPanel>
  );
}

function RiderRow({ t, rider, limit }: { t: T; rider: Rider; limit: number }) {
  const full = limit > 0 && rider.cash_paisa >= limit;
  return (
    <ListRow href={`${path}/${rider.id}`} columns={columns}>
      <span className="flex min-w-0 items-center gap-3">
        <Avatar className="size-10">
          <AvatarFallback name={rider.name} />
        </Avatar>
        <span className="min-w-0">
          <span dir="auto" className="block truncate match-parent text-base font-semibold text-ink">
            {rider.name}
          </span>
          <span className="num block truncate text-sm text-muted">
            <PhoneText phone={rider.phone} />
            {rider.area ? ` · ${rider.area}` : null}
          </span>
        </span>
      </span>
      <span className="justify-self-end lg:justify-self-start">
        <RiderState t={t} rider={rider} />
      </span>
      <span className="num col-span-2 text-sm text-muted lg:col-span-1 lg:text-base lg:text-ink">
        {t("riders.done", { count: rider.month.done })}
        {rider.month.minutes === null ? null : (
          <span className="text-muted">
            {" · "}
            {t("riders.minutes", { count: rider.month.minutes })}
          </span>
        )}
      </span>
      <span className="num text-sm lg:text-end lg:text-base">
        <span className="text-muted lg:hidden">{t("riders.columns.cash")} </span>
        <span className={full ? "font-semibold text-danger-ink" : "font-semibold text-ink"}>
          {formatRs(rider.cash_paisa)}
        </span>
      </span>
      <span className="num text-end text-sm lg:text-base">
        <span className="text-muted lg:hidden">{t("riders.columns.owed")} </span>
        <span className="font-semibold text-ink">{formatRs(rider.owed_paisa)}</span>
      </span>
      <ChevronRight
        aria-hidden
        className="hidden size-5 text-muted lg:block rtl:-scale-x-100"
        strokeWidth={1.75}
      />
    </ListRow>
  );
}

async function Rules({ t }: { t: T }) {
  const settings = await getSettings();
  return (
    <DraftProvider groups={draftGroups(["riders"], teamSpecs(t), settings)}>
      <RiderRules />
      <RecentChanges desk="delivery" />
      <DraftBar />
    </DraftProvider>
  );
}

const Waiting = () => <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />;
