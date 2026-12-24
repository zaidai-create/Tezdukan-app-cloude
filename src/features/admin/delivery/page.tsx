import { Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { PlannedStrip } from "../activity/planned";
import { getAreas } from "../core/areas";
import { idOf, type SearchParams } from "../core/params";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups, settingSpecs } from "../settings/groups";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { AreasPanel } from "./areas";
import { DeliveryDefaults } from "./defaults";
import type { Terms } from "./fees";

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
  const [t, rows, areas, params] = await Promise.all([
    getTranslations("admin"),
    getSettings(),
    getAreas(),
    searchParams,
  ]);
  const nothing = { whatsapp: null, phone: null, email: null, hours: null };
  const specs = settingSpecs(t, { support: nothing, android: { code: 0, name: "", url: "" } });
  const now = rows.delivery?.value ?? {};
  const paisa = (key: string) => (typeof now[key] === "number" ? now[key] : null);
  const defaults: Terms = {
    fee: paisa("fee_paisa"),
    freeAbove: paisa("free_above_paisa"),
    minOrder: paisa("min_order_paisa"),
    eta: paisa("eta_minutes"),
  };

  return (
    <DraftProvider groups={draftGroups(["delivery"], specs, rows)}>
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
