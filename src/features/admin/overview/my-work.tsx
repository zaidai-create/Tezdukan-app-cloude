import { CalendarCheck, CircleCheck, MessagesSquare } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { businessDay, formatNumber } from "@/lib/format";
import { type AdminAccess, hasDesk } from "../access";
import { periodOf } from "../core/period";
import { getColleagues, getFollowups } from "../crm/data";
import { FollowupRow } from "../crm/followup-row";
import { getAdminBadges } from "../shell/data";
import { adminNav, groupColour, mayOpen } from "../shell/nav";
import { adminIcons } from "../shell/nav-icons";
import type { T } from "../shops/fields";
import { ChatListRow } from "../support/chat-list";
import { getCareTeam, getChats, getHelpDesk } from "../support/data";
import { DutyBar } from "../support/duty-bar";
import { MyNumbers } from "../support/team";
import { AdminPage } from "../ui/page";
import { Panel } from "../ui/panel";
import { AppNow } from "./app-now";

/** What fits on a home page before "See all". */
const FEW = 5;
const more =
  "inline-flex h-10 items-center rounded-full px-3 text-sm font-semibold text-primary-strong transition-colors outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring";
const rows = "flex flex-col divide-y divide-glass-line border-t border-glass-line";

/**
 * The home of an employee: their own chats and promises, what waits at their desks, and the
 * pages they may open. The business in numbers is for owners.
 */
export async function MyWork({ access }: { access: AdminAccess }) {
  const [t, badges] = await Promise.all([getTranslations("admin"), getAdminBadges()]);
  const pages = adminNav.filter((item) => item.id !== "overview" && mayOpen(item, access.desks));
  const care = hasDesk(access, "support");
  const calls = hasDesk(access, "crm", "people", "orders", "support");
  const waiting = pages.filter((item) => item.badge && badges[item.badge] > 0);

  return (
    <AdminPage
      title={t("overview.hello", { name: access.session.fullName || t("overview.friend") })}
      hint={t("overview.deskHint")}
    >
      {care ? <Duty /> : null}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-3">
          {care ? <Chats t={t} me={access.session.userId} /> : null}
          {calls ? <Promises t={t} /> : null}
          {care || calls ? null : <AppNow access={access} />}
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Panel title={t("overview.deskWaiting")} flush>
            {waiting.length === 0 ? (
              <p className="flex items-center gap-2.5 px-4 pb-5 text-base text-muted lg:px-5">
                <CircleCheck
                  aria-hidden
                  className="size-5 shrink-0 text-primary-strong"
                  strokeWidth={1.75}
                />
                {t("attention.allClear")}
              </p>
            ) : (
              <ul className={rows}>
                {waiting.map((item) => {
                  const Icon = adminIcons[item.id];
                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        className="flex min-h-16 items-center gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-glass-hover focus-visible:bg-glass-hover lg:px-5"
                      >
                        <span
                          aria-hidden
                          className={`flex size-9 shrink-0 items-center justify-center rounded-[11px] text-on-forest inset-shadow-edge ${groupColour[item.group]}`}
                        >
                          <Icon className="size-5" strokeWidth={1.75} />
                        </span>
                        <span className="min-w-0 flex-1 text-base font-semibold text-ink">
                          {t(`nav.items.${item.id}`)}
                        </span>
                        <span className="num flex h-7 min-w-7 items-center justify-center rounded-full bg-danger px-2 text-sm font-bold text-on-danger">
                          {formatNumber(item.badge ? badges[item.badge] : 0)}
                          <span className="sr-only">{t("nav.waiting")}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          {care || calls ? <AppNow access={access} /> : null}
        </div>
      </div>
      {care ? <Numbers t={t} /> : null}
      <section className="flex flex-col gap-2">
        <h2 className="px-1 font-heading text-lg font-semibold text-ink">
          {t("overview.myPages")}
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
          {pages.map((item) => {
            const Icon = adminIcons[item.id];
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="glass-panel flex min-h-24 items-center gap-4 rounded-xl p-4 transition-transform duration-200 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
                >
                  <span
                    aria-hidden
                    className={`flex size-12 shrink-0 items-center justify-center rounded-lg text-on-forest inset-shadow-edge ${groupColour[item.group]}`}
                  >
                    <Icon className="size-6" strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-heading text-lg font-semibold text-ink">
                      {t(`nav.items.${item.id}`)}
                    </span>
                    <span className="block text-sm text-muted">{t(`nav.hints.${item.id}`)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </AdminPage>
  );
}

async function Duty() {
  const { duty, on_duty } = await getChats({ view: "mine" }, 1, FEW);
  return <DutyBar since={duty} count={on_duty} />;
}

const None = ({ children }: { children: ReactNode }) => (
  <p className="px-4 pb-5 text-base text-muted lg:px-5">{children}</p>
);

/** Their own chats first, then the ones that wait for somebody to take them. */
async function Chats({ t, me }: { t: T; me: string }) {
  const [mine, free, { topics }] = await Promise.all([
    getChats({ view: "mine" }, 1, FEW),
    getChats({ view: "free" }, 1, FEW),
    getHelpDesk(),
  ]);
  const parts = [
    { view: "mine", list: mine, title: t("overview.myChats"), none: t("support.none.mine") },
    { view: "free", list: free, title: t("overview.freeChats"), none: t("support.none.free") },
  ];
  return parts.map(({ view, list, title, none }) => (
    <Panel
      key={view}
      icon={MessagesSquare}
      colour={view === "mine" ? "ocean" : "amber"}
      title={title}
      flush
      action={
        list.total > 0 ? (
          <Link href={`/admin/support?view=${view}`} className={more}>
            {t("overview.seeAll", { count: list.total })}
          </Link>
        ) : null
      }
    >
      {list.rows.length === 0 ? (
        <None>{none}</None>
      ) : (
        <ul className={rows}>
          {list.rows.map((chat) => (
            <ChatListRow key={chat.id} t={t} chat={chat} topics={topics} me={me} slim />
          ))}
        </ul>
      )}
    </Panel>
  ));
}

/** Calls and visits they promised, late ones first. */
async function Promises({ t }: { t: T }) {
  const [locale, list, colleagues] = await Promise.all([
    getLocale(),
    getFollowups("now", true, 1),
    getColleagues(),
  ]);
  return (
    <Panel
      icon={CalendarCheck}
      colour="plum"
      title={t("overview.myFollowups")}
      flush
      action={
        list.total > 0 ? (
          <Link href="/admin/crm?tab=followups" className={more}>
            {t("overview.seeAll", { count: list.total })}
          </Link>
        ) : null
      }
    >
      {list.rows.length === 0 ? (
        <None>{t("crm.tasks.empty.now")}</None>
      ) : (
        <ul className={rows}>
          {list.rows.slice(0, FEW).map((task) => (
            <FollowupRow
              key={task.id}
              t={t}
              locale={locale}
              task={task}
              colleagues={colleagues}
              now={list.now}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

async function Numbers({ t }: { t: T }) {
  const team = await getCareTeam(periodOf({ period: "days30" }, businessDay()));
  const me = team.people.find((person) => person.me);
  if (!me) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="font-heading text-lg font-semibold text-ink">{t("overview.myNumbers")}</h2>
        <Link href="/admin/support?tab=team" className={more}>
          {t("activity.seeAll")}
        </Link>
      </div>
      <MyNumbers t={t} me={me} promise={team.answer_minutes} />
    </section>
  );
}
