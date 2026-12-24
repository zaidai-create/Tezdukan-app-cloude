import { CloudRain, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { PlannedStrip } from "../activity/planned";
import { areaOptions, getAreas } from "../core/areas";
import { idOf, type SearchParams } from "../core/params";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups, settingSpecs } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { AreasPanel } from "./areas";
import { DeliveryDefaults } from "./defaults";
import type { Terms } from "./fees";
import { RushHour } from "./rush";

/** Fees, minimum orders and times: for everyone, for one city, for one area. */
export function DeliveryPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Delivery searchParams={searchParams} />
    </Suspense>
  );
}

async function Delivery({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess("/admin/delivery");
  if (!hasDesk(access, "delivery")) return <NotYourDesk />;
  const [t, rows, areas, zones, params] = await Promise.all([
    getTranslations("admin"),
    getSettings(),
    getAreas(),
    areaOptions(),
    searchParams,
  ]);
  const nothing = { whatsapp: null, phone: null, email: null, hours: null };
  const specs = {
    ...settingSpecs(t, { support: nothing, android: { code: 0, name: "", url: "" } }),
    ...teamSpecs(t, { areas: zones }),
  };
  const rushOn = rows.rush?.value.on === true;
  const now = rows.delivery?.value ?? {};
  const paisa = (key: string) => (typeof now[key] === "number" ? now[key] : null);
  const defaults: Terms = {
    fee: paisa("fee_paisa"),
    freeAbove: paisa("free_above_paisa"),
    minOrder: paisa("min_order_paisa"),
    eta: paisa("eta_minutes"),
  };

  return (
    <DraftProvider groups={draftGroups(["delivery", "rush"], specs, rows)}>
      <AdminPage title={t("deliveryPage.title")} hint={t("deliveryPage.hint")}>
        <PlannedStrip />
        <Panel
          id="defaults"
          icon={Truck}
          colour="amber"
          title={t("deliveryPage.defaults")}
          hint={t("deliveryPage.defaultsHint")}
          flush
        >
          <DeliveryDefaults />
        </Panel>
        <Panel
          id="rush"
          icon={CloudRain}
          colour={rushOn ? "amber" : "ocean"}
          title={t("deliveryPage.rush.title")}
          hint={t("deliveryPage.rush.hint")}
          flush
        >
          <RushHour defaults={defaults} />
        </Panel>
        <AreasPanel
          t={t}
          areas={areas}
          defaults={defaults}
          platformDecides={now.decided_by === "platform"}
          openId={idOf(params.area)}
        />
        <RecentChanges desk="delivery" />
        <DraftBar />
      </AdminPage>
    </DraftProvider>
  );
}
