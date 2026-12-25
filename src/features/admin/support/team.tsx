import { Bot, Clock3, Headset, MessagesSquare, Star, Timer } from "lucide-react";
import { getLocale } from "next-intl/server";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StarRow } from "@/components/ui/star-pick";
import { Link } from "@/i18n/navigation";
import { businessDay, formatNumber } from "@/lib/format";
import { stretchColumns } from "../core/days";
import { hrefWith, type Params } from "../core/params";
import { periodOf, periodQuery } from "../core/period";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { Columns } from "../ui/charts";
import { DownloadButton } from "../ui/download-button";
import { ListPanel, PlainRow, RowLink } from "../ui/list";
import { BarList } from "../ui/marks";
import { Panel } from "../ui/panel";
import { PeriodPick } from "../ui/period-pick";
import { MiniStat, Stat } from "../ui/stat";
import { type CareMember, type CareTeam, getCareTeam, getHelpDesk, topicName } from "./data";

const path = "/admin/support";
const columns =
  "gap-x-3 grid-cols-[44px_minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[44px_minmax(0,1.6fr)_minmax(0,0.7fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1fr)]";

const percent = (t: T, share: number | null) =>
  share === null ? "–" : t("describe.percent", { value: Math.round(share * 100) });
export const span = (t: T, minutes: number | null) =>
  minutes === null
    ? "–"
    : minutes < 60
      ? t("quality.minutes", { value: minutes })
      : t("support.hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
const starText = (value: number | null) => (value === null ? "–" : value.toFixed(1));

/** An owner reads how everybody does; an employee reads their own numbers. */
export async function CareTeamTab({ t, params }: { t: T; params: Params }) {
  const today = businessDay();
  // Stars come slowly: a month says more than the first days of this one.
  const period = periodOf(
    params.period || params.from ? params : { ...params, period: "days30" },
    today,
  );
  const [locale, team, { topics }] = await Promise.all([
    getLocale(),
    getCareTeam(period),
    getHelpDesk(),
  ]);
  const me = team.people.find((person) => person.me);
  const pick = <PeriodPick t={t} path={path} params={params} period={period} today={today} />;
  if (!team.totals) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">{pick}</div>
        {me ? <MyNumbers t={t} me={me} promise={team.answer_minutes} /> : null}
        <Said t={t} said={team.said} withWho={false} />
      </>
    );
  }
  const { totals } = team;
  const { grain, columns: days } = stretchColumns(team.days, locale, (rows) => {
    const chats = rows.reduce((sum, row) => sum + row.chats, 0);
    return { values: [chats], texts: [formatNumber(chats)] };
  });
  const file = (what: "chats" | "helpers") =>
    hrefWith(`/admin/export/${what}`, {}, periodQuery(period));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {pick}
        <span className="sm:ms-auto">
          <DownloadButton href={file("chats")} />
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("support.team.chats")}
          value={formatNumber(totals.chats)}
          icon={MessagesSquare}
          colour="ocean"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("support.team.answered", { count: totals.answered })}
          </span>
        </Stat>
        <Stat
          label={t("support.team.first")}
          value={span(t, totals.first_minutes)}
          icon={Timer}
          colour="amber"
        >
          <span className="mt-1 text-sm text-muted">{t("support.team.firstHint")}</span>
        </Stat>
        <Stat
          label={t("support.team.inTime")}
          value={percent(t, totals.in_time)}
          icon={Clock3}
          colour="green"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("support.team.promise", { minutes: team.answer_minutes })}
          </span>
        </Stat>
        <Stat label={t("quality.stars")} value={starText(totals.stars)} icon={Star} colour="brick">
          <span className="num mt-1 text-sm text-muted">
            {t("support.team.ratings", { count: totals.ratings })}
          </span>
        </Stat>
      </div>
      <Panel title={t("support.team.now")} icon={Headset} colour="teal">
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
          <MiniStat label={t("support.views.waiting")} value={formatNumber(totals.waiting)} />
          <MiniStat label={t("support.states.late")} value={formatNumber(totals.late)} />
          <MiniStat label={t("support.views.free")} value={formatNumber(totals.free)} />
          <MiniStat label={t("support.team.onDuty")} value={formatNumber(totals.on_duty)} />
        </dl>
      </Panel>

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="font-heading text-lg font-semibold text-ink">
            {t("support.team.people")}
          </h2>
          <DownloadButton href={file("helpers")} />
        </div>
        <ListPanel
          label={t("support.team.people")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("support.team.chats"), end: true },
            { label: t("support.team.first"), end: true },
            { label: t("support.team.inTimeHead"), end: true },
            { label: t("quality.stars"), end: true },
            { label: t("support.team.duty"), end: true },
            { label: t("support.team.open"), end: true },
          ]}
        >
          {team.people.map((person) => (
            <Person key={person.id} t={t} person={person} />
          ))}
        </ListPanel>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Panel title={t("support.team.topics")}>
          {team.topics.length === 0 ? (
            <p className="py-2 text-base text-muted">{t("support.team.empty")}</p>
          ) : (
            <div className="-mx-2">
              <BarList
                label={t("support.team.topics")}
                items={team.topics.map((row) => {
                  const topic = topics.find((item) => item.id === row.topic_id);
                  return {
                    key: row.topic_id ?? "none",
                    name: topic ? topicName(topic, locale) : t("support.noTopic"),
                    note:
                      row.stars === null
                        ? undefined
                        : `${t("quality.stars")}: ${starText(row.stars)}`,
                    value: row.chats,
                    text: formatNumber(row.chats),
                    href: topic ? `${path}?view=all&topic=${topic.id}` : undefined,
                  };
                })}
              />
            </div>
          )}
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title={t(`support.team.chart.${grain}`)}>
            <Columns
              data={days}
              series={[t("support.team.chats")]}
              label={t(`support.team.chart.${grain}`)}
              heading={t(`reports.unit.${grain}`)}
              empty={t("support.team.empty")}
            />
          </Panel>
          <Panel
            icon={Bot}
            colour="plum"
            title={t("support.team.tez")}
            hint={t("support.team.tezHint")}
          >
            <dl className="grid grid-cols-2 gap-x-5 gap-y-4">
              <MiniStat label={t("support.team.tezAll")} value={formatNumber(totals.tez)} />
              <MiniStat label={t("support.team.tezAlone")} value={formatNumber(totals.tez_alone)} />
            </dl>
          </Panel>
        </div>
      </div>
      <Said t={t} said={team.said} withWho />
    </>
  );
}

/** What one employee did, big enough to be proud of. Also on their home page. */
export function MyNumbers({ t, me, promise }: { t: T; me: CareMember; promise: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <Stat
        label={t("support.team.myChats")}
        value={formatNumber(me.chats)}
        icon={MessagesSquare}
        colour="ocean"
      >
        <span className="num mt-1 text-sm text-muted">
          {t("support.team.solved", { count: me.finished })}
        </span>
      </Stat>
      <Stat
        label={t("support.team.first")}
        value={span(t, me.first_minutes)}
        icon={Timer}
        colour="amber"
      >
        <span className="num mt-1 text-sm text-muted">
          {me.in_time === null
            ? t("support.team.promise", { minutes: promise })
            : t("support.team.inTimeShort", { share: percent(t, me.in_time) })}
        </span>
      </Stat>
      <Stat label={t("quality.stars")} value={starText(me.stars)} icon={Star} colour="brick">
        <span className="num mt-1 text-sm text-muted">
          {t("support.team.ratings", { count: me.ratings })}
        </span>
      </Stat>
      <Stat
        label={t("support.team.duty")}
        value={span(t, me.duty_minutes)}
        icon={Headset}
        colour="green"
      >
        <span className="num mt-1 text-sm text-muted">
          {t("support.team.messages", { count: me.messages })}
        </span>
      </Stat>
    </div>
  );
}

function Person({ t, person }: { t: T; person: CareMember }) {
  const cell = "num hidden text-end text-base text-ink lg:block";
  return (
    <PlainRow columns={columns}>
      <span className="relative">
        <Avatar className="size-11">
          <AvatarFallback name={person.name} />
        </Avatar>
        {person.duty_since ? (
          <span className="absolute end-0 bottom-0 size-3 rounded-full border-2 border-surface bg-primary-strong">
            <span className="sr-only">{t("support.duty.on")}</span>
          </span>
        ) : null}
      </span>
      <RowLink href={`${path}?view=all&who=${person.id}`}>
        <span dir="auto" className="block truncate match-parent text-base font-semibold text-ink">
          {person.me ? t("crm.me", { name: person.name }) : person.name}
        </span>
        <span className="block truncate text-sm text-muted">
          {person.on_team ? (
            person.duty_since ? (
              <>
                {t("support.duty.on")}
                {" · "}
                <Ago value={person.duty_since} />
              </>
            ) : (
              t("support.duty.off")
            )
          ) : (
            t("support.team.left")
          )}
        </span>
      </RowLink>
      <span className={cell}>{formatNumber(person.chats)}</span>
      <span className={cell}>{span(t, person.first_minutes)}</span>
      <span className={cell}>{percent(t, person.in_time)}</span>
      <span className="num text-end text-base font-semibold text-ink">
        <span className="inline-flex items-center gap-1">
          <Star aria-hidden className="size-4 fill-awning text-awning" />
          {starText(person.stars)}
          <span className="sr-only">{t("support.team.ratings", { count: person.ratings })}</span>
        </span>
      </span>
      <span className={cell}>{span(t, person.duty_minutes)}</span>
      <span className={cell}>
        {person.waiting > 0
          ? t("support.team.openWaiting", { open: person.open, waiting: person.waiting })
          : formatNumber(person.open)}
      </span>
      {/* A phone has room for one figure beside the name; the rest reads as a sentence. */}
      <span className="num col-span-2 col-start-2 text-sm text-muted lg:hidden">
        {t("support.team.short", {
          chats: person.chats,
          first: span(t, person.first_minutes),
          open: person.open,
        })}
      </span>
    </PlainRow>
  );
}

/** The stars people gave, with their own words. */
export function Said({ t, said, withWho }: { t: T; said: CareTeam["said"]; withWho: boolean }) {
  return (
    <Panel title={t("support.team.said")} hint={t("support.team.saidHint")} flush>
      {said.length === 0 ? (
        <p className="px-4 pb-5 text-base text-muted lg:px-5">{t("support.team.noStars")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
          {said.map((row) => (
            <li key={`${row.conversation_id}-${row.at}`}>
              <Link
                href={`${path}/${row.conversation_id}`}
                className="flex flex-col gap-1 px-4 py-3 transition-colors outline-none hover:bg-glass-hover focus-visible:bg-glass-hover lg:px-5"
              >
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StarRow value={row.stars} label={t("support.team.gave", { count: row.stars })} />
                  <span dir="auto" className="min-w-0 truncate text-base font-semibold text-ink">
                    {row.name ?? "–"}
                  </span>
                  <span className="flex min-w-0 text-sm text-muted">
                    {withWho && row.who ? (
                      <>
                        <span dir="auto" className="truncate">
                          {row.who.name}
                        </span>
                        <span className="shrink-0 px-1">·</span>
                      </>
                    ) : null}
                    <Ago value={row.at} />
                  </span>
                </span>
                {row.said ? (
                  <span dir="auto" className="match-parent text-base text-pretty text-ink">
                    {row.said}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
