import { cn } from "cn";
import { CalendarCheck, MessageSquareShare, Phone } from "lucide-react";
import { getLocale } from "next-intl/server";
import { localName } from "@/features/ordering/labels";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import { hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { ListPanel, NothingHere, Pager } from "../ui/list";
import { Segments } from "../ui/segments";
import { getColleagues, getFollowups, TASKS_PER_PAGE } from "./data";
import { dueState } from "./due";
import { type Followup, followupViews, leadStages, type SubjectKind } from "./schemas";
import { TaskRow } from "./task-row";

const path = "/admin/crm";
const pages: Record<SubjectKind, string> = {
  lead: "/admin/crm",
  person: "/admin/users",
  shop: "/admin/shops",
  org: "/admin/distributors",
};

const stageOf = (state: string | null) => leadStages.find((stage) => stage === state);

/** Everything someone promised to do, the late ones first. */
export async function FollowupsTab({ t, params }: { t: T; params: Params }) {
  const view = oneOf(followupViews, params.show);
  const mine = params.mine !== "0";
  const page = pageOf(params.page);
  const [locale, list, colleagues] = await Promise.all([
    getLocale(),
    getFollowups(view, mine, page),
    getColleagues(),
  ]);
  const counts = {
    now: list.counts.late + list.counts.today,
    coming: list.counts.coming,
    done: list.counts.done,
  };
  const late = list.rows.filter((row) => dueState(row.due_at, list.now) === "late");
  const today = list.rows.filter((row) => dueState(row.due_at, list.now) !== "late");
  const parts =
    view === "now" && late.length > 0 && today.length > 0
      ? [
          { key: "late", title: t("crm.tasks.lateTitle"), rows: late },
          { key: "today", title: t("crm.tasks.todayTitle"), rows: today },
        ]
      : [{ key: "all", title: null, rows: list.rows }];

  const row = (task: Followup) => {
    const { about, ...rest } = task;
    if (!about) return null;
    const area = about.area ? localName({ name: about.area, name_ur: about.area_ur }, locale) : "";
    const tel = telHref(about.phone);
    const chat = whatsappHref(about.whatsapp ?? about.phone);
    const button =
      "flex size-10 items-center justify-center rounded-full text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5";
    return (
      <TaskRow
        key={task.id}
        task={rest}
        subject={{ kind: about.kind, id: about.id, name: about.name }}
        stage={about.kind === "lead" ? stageOf(about.state) : undefined}
        colleagues={colleagues}
        now={list.now}
        about={
          <Link
            href={`${pages[about.kind]}/${about.id}`}
            className="flex max-w-full min-w-0 rounded-sm text-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span dir="auto" className="max-w-full shrink-0 truncate">
              {about.name}
            </span>
            {[about.contact, area].map((part, index) =>
              part ? (
                <span
                  key={part}
                  // The title mostly says whom to call; a phone has no room to say it twice.
                  className={cn(
                    "flex min-w-0 font-normal text-muted",
                    index === 0 && area && "max-sm:hidden",
                  )}
                >
                  <span className="shrink-0 px-1">·</span>
                  <span dir="auto" className="min-w-0 truncate">
                    {part}
                  </span>
                </span>
              ) : null,
            )}
          </Link>
        }
        contact={
          <span className="flex">
            {tel ? (
              <a href={tel} aria-label={`${t("list.call")}: ${about.name}`} className={button}>
                <Phone aria-hidden strokeWidth={1.75} />
              </a>
            ) : null}
            {chat ? (
              <a
                href={chat}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${t("list.whatsapp")}: ${about.name}`}
                className={button}
              >
                <MessageSquareShare aria-hidden strokeWidth={1.75} />
              </a>
            ) : null}
          </span>
        }
      />
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segments
          label={t("crm.tabs.followups")}
          items={followupViews.map((item) => ({
            href: hrefWith(path, params, { show: item === "now" ? null : item, page: null }),
            label: t(`crm.tasks.views.${item}`),
            active: item === view,
            count: counts[item],
            alert: item === "now" && list.counts.late > 0,
          }))}
        />
        <Segments
          className="sm:ms-auto"
          label={t("crm.tasks.whose")}
          items={[
            {
              href: hrefWith(path, params, { mine: null, page: null }),
              label: t("crm.tasks.mine"),
              active: mine,
            },
            {
              href: hrefWith(path, params, { mine: "0", page: null }),
              label: t("crm.tasks.everyone"),
              active: !mine,
            },
          ]}
        />
      </div>
      {list.rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={CalendarCheck}
            title={t(`crm.tasks.empty.${view}`)}
            hint={t("crm.tasks.emptyHint")}
          />
        </div>
      ) : (
        parts.map((part, index) => (
          <section key={part.key} className="flex flex-col gap-2">
            {part.title ? (
              <h2 className="px-1 font-heading text-lg font-semibold text-ink">{part.title}</h2>
            ) : null}
            <ListPanel
              label={part.title ?? t("crm.tabs.followups")}
              columns="lg:hidden"
              titles={[]}
              footer={
                index === parts.length - 1 ? (
                  <Pager
                    path={path}
                    params={params}
                    page={page}
                    size={TASKS_PER_PAGE}
                    total={list.total}
                  />
                ) : null
              }
            >
              {part.rows.map(row)}
            </ListPanel>
          </section>
        ))
      )}
    </>
  );
}
