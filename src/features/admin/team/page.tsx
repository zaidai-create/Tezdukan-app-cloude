import { ShieldCheck, UserRoundPlus, UsersRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatPkMobile } from "@/lib/phone";
import { getAdminAccess } from "../access";
import { RecentChanges } from "../activity/list";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { ListPanel, NothingHere, PlainRow, RowLink } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { PhoneText } from "../ui/phone-text";
import { getTeam, type TeamMember } from "./data";
import { SeatSheet } from "./seat-sheet";

const columns =
  "gap-x-3 grid-cols-[44px_minmax(0,1fr)_auto] lg:gap-x-6 lg:grid-cols-[44px_minmax(0,1.3fr)_minmax(0,2fr)_132px_120px_104px]";

/** Who may use this panel, and which parts of it. For owners only. */
export function TeamPage() {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={5} />}>
      <Team />
    </Suspense>
  );
}

async function Team() {
  const access = await getAdminAccess("/admin/team");
  if (!access.owner) return <NotYourDesk />;
  const [t, team] = await Promise.all([getTranslations("admin"), getTeam()]);
  const add = (
    <SeatSheet variant="primary" size="md">
      <UserRoundPlus aria-hidden strokeWidth={1.75} />
      {t("team.add")}
    </SeatSheet>
  );

  return (
    <AdminPage title={t("team.title")} hint={t("team.hint")} actions={add}>
      <ListPanel
        label={t("team.title")}
        columns={columns}
        titles={[
          { label: "" },
          { label: t("fields.name") },
          { label: t("team.may") },
          { label: t("users.seenTitle") },
          { label: t("team.changesTitle") },
          { label: "" },
        ]}
      >
        {team.map((member) => (
          <Member key={member.id} t={t} member={member} />
        ))}
      </ListPanel>
      {team.length === 1 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere icon={UsersRound} title={t("team.alone")} hint={t("team.aloneHint")} />
        </div>
      ) : null}
      <RecentChanges desk="team" />
    </AdminPage>
  );
}

function Member({ t, member }: { t: T; member: TeamMember }) {
  const name = member.full_name || (member.phone ? formatPkMobile(member.phone) : "–");
  const seen = member.last_seen_at ? <Ago value={member.last_seen_at} /> : t("team.neverSeen");
  return (
    <PlainRow columns={columns}>
      <Avatar className="size-11">
        <AvatarFallback name={name} />
      </Avatar>
      <div className="min-w-0">
        <RowLink href={`/admin/users/${member.id}`}>
          <span dir="auto" className="block truncate match-parent text-base font-semibold text-ink">
            {name}
          </span>
        </RowLink>
        <span className="block truncate text-sm text-muted">
          {member.phone ? <PhoneText phone={member.phone} /> : null}
          <span className="lg:hidden">
            {" · "}
            {seen}
          </span>
        </span>
      </div>
      <div className="order-last col-span-full flex flex-wrap gap-1.5 lg:order-none lg:col-span-1">
        {member.is_owner ? (
          <StatusBadge tone="success" icon={ShieldCheck}>
            {t("team.everything")}
          </StatusBadge>
        ) : (
          member.desks.map((desk) => (
            <span
              key={desk}
              className="rounded-full bg-glass-well px-2.5 py-1 text-sm font-medium text-ink"
            >
              {t(`desks.${desk}`)}
            </span>
          ))
        )}
      </div>
      <span className="hidden truncate text-base text-ink lg:block">{seen}</span>
      <span className="relative z-10 hidden lg:block">
        {member.changes_30d > 0 ? (
          <Link
            href={`/admin/activity?by=${member.id}`}
            className="num rounded-sm text-base font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("team.changes", { count: member.changes_30d })}
          </Link>
        ) : (
          <span className="text-base text-muted">{t("team.noChanges")}</span>
        )}
      </span>
      <span className="relative z-10 flex justify-end">
        {member.is_me ? (
          <span className="text-sm font-semibold text-muted">{t("team.you")}</span>
        ) : member.phone ? (
          <SeatSheet
            member={{ name, phone: member.phone, owner: member.is_owner, desks: member.desks }}
          >
            {t("team.change")}
          </SeatSheet>
        ) : null}
      </span>
    </PlainRow>
  );
}
