import { CalendarPlus, NotebookPen, Pencil, ShieldQuestion } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, hasDesk } from "../access";
import type { T } from "../shops/fields";
import { EditSheet } from "../ui/edit-sheet";
import { Panel } from "../ui/panel";
import { getAbout, getColleagues, getKnownTags } from "./data";
import { momentIn } from "./due";
import { cardFields, limitFields, taskFields } from "./fields";
import type { Subject } from "./schemas";
import { TaskRow } from "./task-row";
import { Timeline } from "./timeline";
import { TouchSheet } from "./touch-sheet";

/** Notes shown before "Older". */
const SHORT = 4;

/**
 * What the team knows about a person, a dukan or a company: follow-ups, calls and notes, words of
 * its own and who looks after them. The same panel on every page that shows one of them.
 */
export async function AboutPanel({
  t,
  access,
  subject,
}: {
  t: T;
  access: AdminAccess;
  subject: Subject & { kind: "person" | "shop" | "org" };
}) {
  if (!hasDesk(access, "crm", "people", "orders", "support")) return null;
  const [about, colleagues, tags] = await Promise.all([
    getAbout(subject.kind, subject.id),
    getColleagues(),
    getKnownTags(subject.kind),
  ]);
  const now = about.now;
  const [latest, older] = [about.notes.slice(0, SHORT), about.notes.slice(SHORT)];

  return (
    <Panel
      icon={NotebookPen}
      colour="plum"
      title={t("crm.about.title")}
      hint={t("crm.about.hint")}
      action={
        <EditSheet
          entity={`${subject.kind}_card`}
          id={subject.id}
          title={t("crm.about.card")}
          hint={subject.name}
          groups={cardFields(t, { colleagues, tags })}
          values={{ tags: about.tags, keeper_id: about.keeper?.id }}
          later={false}
          variant="ghost"
        >
          <Pencil aria-hidden strokeWidth={1.75} />
          {t("catalog.editButton")}
        </EditSheet>
      }
      flush
    >
      <div className="flex flex-col gap-4 px-4 pb-4 lg:px-5">
        {about.tags.length > 0 || about.keeper ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {about.tags.map((tag) => (
              <bdi
                key={tag}
                className="max-w-full truncate rounded-full bg-glass-well px-3 text-sm leading-8 font-semibold text-ink"
              >
                {tag}
              </bdi>
            ))}
            {about.keeper ? (
              <span className="text-sm text-muted">
                {t("crm.about.keeper", { name: `\u2068${about.keeper.name}\u2069` })}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <TouchSheet subject={subject} tasks={about.tasks} colleagues={colleagues} size="sm">
            <NotebookPen aria-hidden strokeWidth={1.75} />
            {t("crm.about.write")}
          </TouchSheet>
          <EditSheet
            entity="task"
            id={null}
            title={t("crm.tasks.add")}
            hint={subject.name}
            groups={taskFields(t, colleagues)}
            values={{
              kind: "call",
              due_at: momentIn(1, now),
              assigned_to: colleagues.find((person) => person.me)?.id,
            }}
            fixed={{ [`${subject.kind}_id`]: subject.id }}
          >
            <CalendarPlus aria-hidden strokeWidth={1.75} />
            {t("crm.tasks.add")}
          </EditSheet>
        </div>
      </div>
      {about.tasks.length > 0 ? (
        <ul
          aria-label={t("crm.tabs.followups")}
          className="flex flex-col divide-y divide-glass-line border-t border-glass-line"
        >
          {about.tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              subject={subject}
              colleagues={colleagues}
              now={now}
              compact
            />
          ))}
        </ul>
      ) : null}
      {about.notes.length > 0 ? (
        <div className="flex flex-col gap-4 border-t border-glass-line px-4 py-4 lg:px-5">
          <Timeline notes={latest} />
          {older.length > 0 ? (
            <details className="group">
              <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center rounded-full px-3 text-sm font-semibold text-primary-strong outline-none group-open:hidden hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring">
                {t("crm.about.older", { count: older.length })}
              </summary>
              <Timeline notes={older} />
            </details>
          ) : null}
        </div>
      ) : (
        <p className="border-t border-glass-line px-4 py-4 text-sm text-muted lg:px-5">
          {t("crm.about.empty")}
        </p>
      )}
    </Panel>
  );
}

/** How much this customer may order, on their page. Against joke orders, or for a trusted buyer. */
export async function LimitsPanel({
  t,
  access,
  person,
}: {
  t: T;
  access: AdminAccess;
  person: { id: string; name: string };
}) {
  if (!hasDesk(access, "orders", "people")) return null;
  const about = await getAbout("person", person.id);
  return (
    <Panel
      icon={ShieldQuestion}
      colour={about.limits === "own" ? "brick" : "teal"}
      title={t("crm.limits.title")}
      hint={t(`crm.limits.${about.limits}`)}
      action={
        <EditSheet
          entity="person_limits"
          id={person.id}
          title={t("crm.limits.title")}
          hint={person.name}
          groups={limitFields(t)}
          values={about}
        >
          {t("crm.limits.change")}
        </EditSheet>
      }
    >
      {about.limits === "own" ? (
        <dl className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-sm text-muted">{t("fields.order_paisa")}</dt>
            <dd className="num text-base font-semibold text-ink">
              {about.order_paisa === null ? t("settings.noLimit") : formatRs(about.order_paisa)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">{t("fields.open_orders")}</dt>
            <dd className="num text-base font-semibold text-ink">
              {about.open_orders === null ? t("settings.noLimit") : formatNumber(about.open_orders)}
            </dd>
          </div>
        </dl>
      ) : null}
    </Panel>
  );
}
