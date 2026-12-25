import { FileUp } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { type AdminAccess, getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, oneOf, type Params, type SearchParams } from "../core/params";
import { getAdminBadges } from "../shell/data";
import type { T } from "../shops/fields";
import { DownloadButton } from "../ui/download-button";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { getKnownTags } from "./data";
import { leadFilterOf } from "./filter";
import { FollowupsTab } from "./followups";
import { CustomersTab } from "./groups";
import { AddLead, Pipeline } from "./pipeline";
import { ResultsTab } from "./results";
import { leadStages } from "./schemas";

const path = "/admin/crm";
export const crmTabs = ["pipeline", "followups", "customers", "results"] as const;
type CrmTab = (typeof crmTabs)[number];

/** Who may open which part; the database asks the same desks (part 7 of the migrations). */
const mayOpen: Record<CrmTab, (access: AdminAccess) => boolean> = {
  pipeline: (access) => hasDesk(access, "crm"),
  followups: (access) => hasDesk(access, "crm", "people", "orders", "support"),
  customers: (access) => hasDesk(access, "crm", "growth", "people"),
  results: (access) => hasDesk(access, "crm"),
};

/** New dukans on their way, what was promised to whom, and customers by how they buy. */
export function CrmPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Crm searchParams={searchParams} />
    </Suspense>
  );
}

async function Crm({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  const tabs = crmTabs.filter((tab) => mayOpen[tab](access));
  if (tabs.length === 0) return <NotYourDesk />;
  const [t, params, badges] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    getAdminBadges(),
  ]);
  const tab = oneOf(tabs, params.tab);

  return (
    <AdminPage
      title={t("crm.title")}
      hint={t(`crm.hints.${tab}`)}
      actions={tab === "pipeline" ? <PipelineActions t={t} params={params} /> : null}
    >
      {tabs.length > 1 ? (
        <Segments
          label={t("crm.title")}
          items={tabs.map((item) => ({
            href: hrefWith(path, {}, { tab: item === tabs[0] ? null : item }),
            label: t(`crm.tabs.${item}`),
            active: item === tab,
            count: item === "followups" && badges.crm > 0 ? badges.crm : undefined,
            alert: item === "followups" && badges.crm > 0,
          }))}
        />
      ) : null}
      {/* Each tab reads its own numbers, so a slow one never holds up the page around it. */}
      <Suspense key={tab} fallback={<TabSkeleton />}>
        {tab === "pipeline" ? <Pipeline t={t} params={params} /> : null}
        {tab === "followups" ? <FollowupsTab t={t} params={params} /> : null}
        {tab === "customers" ? <CustomersTab t={t} params={params} access={access} /> : null}
        {tab === "results" ? <ResultsTab t={t} params={params} /> : null}
      </Suspense>
    </AdminPage>
  );
}

async function PipelineActions({ t, params }: { t: T; params: Params }) {
  const tags = await getKnownTags("lead");
  const { person, ...filter } = leadFilterOf(params);
  return (
    <>
      <DownloadButton
        href={hrefWith(
          "/admin/export/leads",
          {},
          {
            q: filter.query,
            kind: filter.kind,
            area: filter.area,
            source: filter.source,
            person,
            tag: filter.tag,
            stage: leadStages.find((item) => item === first(params.stage)),
          },
        )}
      />
      <Button asChild variant="secondary" size="md">
        <Link href={`${path}/upload`}>
          <FileUp aria-hidden strokeWidth={1.75} />
          {t("upload.button")}
        </Link>
      </Button>
      <AddLead t={t} tags={tags} />
    </>
  );
}

const TabSkeleton = () => (
  <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />
);
