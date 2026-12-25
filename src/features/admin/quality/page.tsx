import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { type AdminAccess, getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { hrefWith, oneOf, type Params, type SearchParams } from "../core/params";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import type { T } from "../shops/fields";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { CustomersTab } from "./customers";
import { DukansTab } from "./dukans";
import { QualityRules } from "./rules";

const path = "/admin/quality";
const tabs = ["dukans", "customers", "rules"] as const;
type Tab = (typeof tabs)[number];

/** Who may open which part; the database asks again. */
const mayOpen = (access: AdminAccess, tab: Tab): boolean =>
  tab === "dukans"
    ? hasDesk(access, "people", "orders", "support", "crm")
    : tab === "customers"
      ? hasDesk(access, "orders", "people", "support")
      : hasDesk(access, "orders");

/** How well dukans serve, which customers cost them orders, and the limits for both. */
export function QualityPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={8} />}>
      <Quality searchParams={searchParams} />
    </Suspense>
  );
}

async function Quality({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  const open = tabs.filter((tab) => mayOpen(access, tab));
  if (open.length === 0) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const tab = oneOf(open, params.tab);
  return (
    <AdminPage title={t("quality.title")} hint={t("quality.hint")}>
      {open.length > 1 ? (
        <Segments
          label={t("quality.title")}
          items={open.map((item) => ({
            href: hrefWith(path, {}, { tab: item === open[0] ? null : item }),
            label: t(`quality.tabs.${item}`),
            active: item === tab,
          }))}
        />
      ) : null}
      <Suspense key={tab} fallback={<Waiting />}>
        <Body t={t} tab={tab} access={access} params={params} />
      </Suspense>
    </AdminPage>
  );
}

async function Body({
  t,
  tab,
  access,
  params,
}: {
  t: T;
  tab: Tab;
  access: AdminAccess;
  params: Params;
}) {
  if (tab === "dukans") return <DukansTab t={t} params={params} access={access} />;
  if (tab === "customers") return <CustomersTab t={t} params={params} access={access} />;
  const settings = await getSettings();
  return (
    <DraftProvider groups={draftGroups(["limits", "quality"], teamSpecs(t), settings)}>
      <QualityRules />
      <RecentChanges desk="orders" />
      <DraftBar />
    </DraftProvider>
  );
}

const Waiting = () => <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />;
