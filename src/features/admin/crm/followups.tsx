import { CalendarCheck } from "lucide-react";
import { getLocale } from "next-intl/server";
import { hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { ListPanel, NothingHere, Pager } from "../ui/list";
import { Segments } from "../ui/segments";
import { getColleagues, getFollowups, TASKS_PER_PAGE } from "./data";
import { dueState } from "./due";
import { FollowupRow } from "./followup-row";
import { type Followup, followupViews } from "./schemas";

const path = "/admin/crm";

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

  const row = (task: Followup) => (
    <FollowupRow
      key={task.id}
      t={t}
      locale={locale}
      task={task}
      colleagues={colleagues}
      now={list.now}
    />
  );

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
