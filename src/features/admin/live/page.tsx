import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { type AdminAccess, getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { areaOptions } from "../core/areas";
import { first, hrefWith, idOf, oneOf, type SearchParams } from "../core/params";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import { FilterPick } from "../ui/filter-pick";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { getLive } from "./data";
import { LiveRules } from "./rules";
import { LiveView } from "./view";

const path = "/admin/live";
const liveTabs = ["board", "map", "rules"] as const;
/** Hyderabad, where the first dukans are; only until something is on the map. */
const home = { lat: 25.396, lng: 68.3578 };

/** Orders while they happen: a clock on each, reminders, a map, and the limits behind them. */
export function LivePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={6} />}>
      <LiveOrders searchParams={searchParams} />
    </Suspense>
  );
}

async function LiveOrders({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "orders", "support", "delivery")) return <NotYourDesk />;
  const [t, params, areas] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    areaOptions({ cities: true }),
  ]);
  const tab = oneOf(liveTabs, params.tab);
  const area = idOf(first(params.area));

  const tabs = (
    <Segments
      label={t("live.title")}
      items={liveTabs.map((item) => ({
        href: hrefWith(path, { area: params.area }, { tab: item === "board" ? null : item }),
        label: t(`live.tabs.${item}`),
        active: item === tab,
      }))}
    />
  );
  return (
    <AdminPage
      title={t("live.title")}
      hint={t("live.hint")}
      actions={
        tab === "rules" ? null : (
          <FilterPick param="area" label={t("live.allAreas")} options={areas} />
        )
      }
    >
      {tab === "rules" ? (
        <>
          {tabs}
          <Suspense fallback={<Waiting />}>
            <Rules />
          </Suspense>
        </>
      ) : (
        <Suspense
          key={area ?? "all"}
          fallback={
            <>
              {tabs}
              <Waiting />
            </>
          }
        >
          <Orders access={access} area={area} as={tab} tabs={tabs} />
        </Suspense>
      )}
    </AdminPage>
  );
}

async function Orders({
  access,
  area,
  as,
  tabs,
}: {
  access: AdminAccess;
  area: string | null;
  as: "board" | "map";
  tabs: ReactNode;
}) {
  const live = await getLive(area);
  return (
    <LiveView
      live={live}
      as={as}
      tabs={tabs}
      centre={home}
      mayMove={hasDesk(access, "orders")}
      mayRemind={hasDesk(access, "orders", "support")}
      mayOpen={hasDesk(access, "people")}
    />
  );
}

async function Rules() {
  const [t, rows] = await Promise.all([getTranslations("admin"), getSettings()]);
  return (
    <DraftProvider groups={draftGroups(["speed"], teamSpecs(t), rows)}>
      <LiveRules />
      <RecentChanges desk="orders" />
      <DraftBar />
    </DraftProvider>
  );
}

const Waiting = () => <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />;
