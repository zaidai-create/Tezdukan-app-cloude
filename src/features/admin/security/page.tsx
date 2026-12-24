import { KeyRound, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatPkMobile } from "@/lib/phone";
import { type AdminAccess, getAdminAccess } from "../access";
import { RecentChanges } from "../activity/list";
import { hrefWith, oneOf, type SearchParams } from "../core/params";
import { getSecurity, type PanelMember } from "../lock/data";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { AdminPage, AdminPageSkeleton } from "../ui/page";
import { Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { Segments } from "../ui/segments";
import { ChangePin } from "./change-pin";
import { ClearPin, Devices } from "./devices";
import { SecurityRules } from "./rules";

const path = "/admin/security";
const tabs = ["mine", "team", "rules"] as const;
type Tab = (typeof tabs)[number];

/** Everybody's own PIN and devices; for owners also the team's, and the rules of the lock. */
export function SecurityPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={4} />}>
      <Security searchParams={searchParams} />
    </Suspense>
  );
}

async function Security({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const tab = access.owner ? oneOf(tabs, params.tab) : "mine";
  return (
    <AdminPage title={t("security.title")} hint={t("security.hint")}>
      {access.owner ? (
        <Segments
          label={t("security.title")}
          items={tabs.map((item) => ({
            href: hrefWith(path, {}, { tab: item === "mine" ? null : item }),
            label: t(`security.tabs.${item}`),
            active: item === tab,
          }))}
        />
      ) : null}
      <Suspense
        key={tab}
        fallback={<div aria-hidden className="glass-panel h-[60vh] animate-pulse rounded-xl" />}
      >
        <Body t={t} tab={tab} access={access} />
      </Suspense>
    </AdminPage>
  );
}

async function Body({ t, tab, access }: { t: T; tab: Tab; access: AdminAccess }) {
  if (tab === "rules") {
    const settings = await getSettings();
    return (
      <DraftProvider groups={draftGroups(["security"], teamSpecs(t), settings)}>
        <SecurityRules />
        <RecentChanges desk="team" />
        <DraftBar />
      </DraftProvider>
    );
  }
  const { pin_set_at, devices, team } = await getSecurity();
  if (tab === "team") {
    return (
      <>
        {(team ?? []).map((member) => (
          <Member key={member.id} t={t} member={member} />
        ))}
        <RecentChanges desk="team" />
      </>
    );
  }
  return (
    <>
      <Panel
        id="pin"
        icon={KeyRound}
        colour="green"
        title={t("security.pin")}
        hint={
          <>
            {t("security.pinHint")}
            {pin_set_at ? (
              <>
                {" "}
                {t("security.pinSince")} <Ago value={pin_set_at} />
              </>
            ) : null}
          </>
        }
        action={<ChangePin />}
      />
      <Panel
        id="devices"
        icon={MonitorSmartphone}
        colour="ocean"
        title={t("security.devices")}
        hint={t("security.devicesHint")}
        flush
      >
        <Devices devices={devices} owner={access.owner} mine />
      </Panel>
    </>
  );
}

/** One colleague: do they have a PIN, and where did they open the panel. */
function Member({ t, member }: { t: T; member: PanelMember }) {
  const name = member.name || (member.phone ? formatPkMobile(member.phone) : "–");
  return (
    <Panel
      icon={member.owner ? ShieldCheck : KeyRound}
      colour={member.owner ? "green" : "teal"}
      title={
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <bdi>{name}</bdi>
          {member.locked_until ? (
            <StatusBadge tone="danger">{t("security.lockedOut")}</StatusBadge>
          ) : member.pin_set_at ? null : (
            <StatusBadge tone="warning">{t("security.noPin")}</StatusBadge>
          )}
        </span>
      }
      hint={
        <>
          {member.me ? t("security.you") : member.owner ? t("security.owner") : t("security.staff")}
          {member.phone ? (
            <>
              {" · "}
              <PhoneText phone={member.phone} />
            </>
          ) : null}
          {member.pin_set_at ? (
            <>
              {" · "}
              {t("security.hasPin")} <Ago value={member.pin_set_at} />
            </>
          ) : null}
        </>
      }
      action={member.pin_set_at && !member.me ? <ClearPin id={member.id} name={name} /> : undefined}
      flush
    >
      {member.devices.length > 0 ? (
        <Devices devices={member.devices} owner mine={member.me} />
      ) : (
        <p className="border-t border-glass-line px-4 py-4 text-base text-muted lg:px-5">
          {t("security.noDevices")}
        </p>
      )}
    </Panel>
  );
}
