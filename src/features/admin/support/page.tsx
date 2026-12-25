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
import { ChatsTab } from "./chats";
import { QuestionsTab } from "./questions";
import { RepliesTab } from "./replies";
import { CareRules } from "./rules";
import { CareTeamTab } from "./team";

const path = "/admin/support";
const tabs = ["chats", "questions", "replies", "team", "rules"] as const;
type Tab = (typeof tabs)[number];

/** Who may open which part; the database asks again. */
const mayOpen = (access: AdminAccess, tab: Tab): boolean =>
  tab === "chats" || tab === "team"
    ? hasDesk(access, "support")
    : tab === "rules"
      ? hasDesk(access, "control")
      : hasDesk(access, "support", "control");

/** Customer care: the chats, the help everybody can read, and how well the team answers. */
export function SupportPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Care searchParams={searchParams} />
    </Suspense>
  );
}

async function Care({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  const open = tabs.filter((tab) => mayOpen(access, tab));
  if (open.length === 0) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const tab = oneOf(open, params.tab);
  return (
    <AdminPage
      title={t("support.title")}
      hint={t(
        tab === "team" && !access.owner ? "support.tabHints.mine" : `support.tabHints.${tab}`,
      )}
    >
      <Segments
        label={t("support.title")}
        items={open.map((item) => ({
          href: hrefWith(path, {}, { tab: item === open[0] ? null : item }),
          label: t(item === "team" && !access.owner ? "support.tabs.mine" : `support.tabs.${item}`),
          active: item === tab,
        }))}
      />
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
  switch (tab) {
    case "chats":
      return <ChatsTab t={t} params={params} access={access} />;
    case "questions":
      return <QuestionsTab t={t} params={params} access={access} />;
    case "replies":
      return <RepliesTab t={t} />;
    case "team":
      return <CareTeamTab t={t} params={params} />;
    case "rules":
      return (
        <DraftProvider groups={draftGroups(["care"], teamSpecs(t), await getSettings())}>
          <CareRules />
          <RecentChanges desk="support" />
          <DraftBar />
        </DraftProvider>
      );
  }
}

const Waiting = () => <div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />;
