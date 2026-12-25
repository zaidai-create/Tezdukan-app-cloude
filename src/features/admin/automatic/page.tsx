import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { getRuleResults } from "./data";
import { AutomaticRules } from "./rules";

/** Work the panel does by itself, a switch for each piece. */
export function AutomaticPage() {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={7} />}>
      <Automatic />
    </Suspense>
  );
}

async function Automatic() {
  const access = await getAdminAccess("/admin/automatic");
  if (!hasDesk(access, "growth")) return <NotYourDesk />;
  const [t, settings, results] = await Promise.all([
    getTranslations("admin"),
    getSettings(),
    getRuleResults(),
  ]);
  return (
    <AdminPage title={t("automatic.title")} hint={t("automatic.hint")}>
      <DraftProvider groups={draftGroups(["rules"], teamSpecs(t), settings)}>
        <AutomaticRules results={results} />
        <RecentChanges desk="growth" />
        <DraftBar />
      </DraftProvider>
    </AdminPage>
  );
}
