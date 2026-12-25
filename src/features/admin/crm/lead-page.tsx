import { cn } from "cn";
import {
  ArchiveX,
  CalendarPlus,
  Check,
  Handshake,
  Info,
  NotebookPen,
  Pencil,
  Store,
  Undo2,
  UsersRound,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { localName } from "@/features/ordering/labels";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { areaOptions } from "../core/areas";
import type { Option } from "../core/fields";
import { idOf } from "../core/params";
import type { Change } from "../core/types";
import { orgFields } from "../orgs/fields";
import { shopFields, type T } from "../shops/fields";
import { ActionButton } from "../ui/action-button";
import { ContactLinks } from "../ui/contact";
import { EditSheet } from "../ui/edit-sheet";
import { NothingHere } from "../ui/list";
import { Note } from "../ui/note";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Facts, Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { ApprovalTag } from "../ui/tags";
import { getAbout, getColleagues, getKnownTags, getLead } from "./data";
import { daysUntil, momentIn } from "./due";
import { leadFields, taskFields } from "./fields";
import { JoinButton } from "./join-button";
import { kindIcons, stageIcons, stageTones } from "./looks";
import { MoveButton } from "./move-lead";
import { isHandStage, type LeadPageData, leadStages, type Subject } from "./schemas";
import { TaskRow } from "./task-row";
import { Timeline } from "./timeline";
import { TouchSheet } from "./touch-sheet";

const pages = { lead: "/admin/crm", shop: "/admin/shops", org: "/admin/distributors" } as const;

/** One lead: where it stands, what was said, what comes next, and what it became. */
export function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={0} rows={7} />}>
      <LeadDetails params={params} />
    </Suspense>
  );
}

async function LeadDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/crm/${id}`);
  if (!hasDesk(access, "crm")) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, locale, lead, about, colleagues, areas, tags] = await Promise.all([
    getTranslations("admin"),
    getLocale(),
    getLead(id),
    getAbout("lead", id),
    getColleagues(),
    areaOptions(),
    getKnownTags("lead"),
  ]);
  if (!lead) notFound();

  const subject: Subject = { kind: "lead", id: lead.id, name: lead.name };
  const area = lead.area ? localName({ name: lead.area, name_ur: lead.area_ur }, locale) : null;
  const inDays = -daysUntil(lead.stage_since, about.now);
  const mayAdd = hasDesk(access, "people");
  const open = isHandStage(lead.stage);
  const same = lead.matches.filter((item) => item.kind !== "lead");
  const twins = lead.matches.filter((item) => item.kind === "lead");

  return (
    <AdminPage
      back={{ href: "/admin/crm", label: t("crm.title") }}
      title={<bdi>{lead.name}</bdi>}
      hint={
        <>
          {t(`options.kind.${lead.kind}`)}
          {area ? (
            <>
              {" · "}
              <bdi>{area}</bdi>
            </>
          ) : null}
        </>
      }
      tags={
        <>
          <StatusBadge tone={stageTones[lead.stage]} icon={stageIcons[lead.stage]}>
            {t(`options.stage.${lead.stage}`)}
          </StatusBadge>
          {lead.is_active ? null : <StatusBadge tone="neutral">{t("crm.away")}</StatusBadge>}
          {lead.tags.map((tag) => (
            <bdi
              key={tag}
              className="max-w-full truncate rounded-full bg-glass-well px-3 text-sm leading-7 font-semibold text-ink"
            >
              {tag}
            </bdi>
          ))}
        </>
      }
      actions={
        <>
          <EditSheet
            entity="lead"
            id={lead.id}
            title={lead.name}
            groups={leadFields(t, { areas, colleagues, tags })}
            values={{ ...lead, assigned_to: lead.assigned?.id }}
            size="md"
          >
            <Pencil aria-hidden strokeWidth={1.75} />
            {t("catalog.editButton")}
          </EditSheet>
          {open ? <MoveButton lead={subject} stage={lead.stage} /> : null}
          <TouchSheet
            subject={subject}
            stage={lead.stage}
            tasks={about.tasks}
            colleagues={colleagues}
          >
            <NotebookPen aria-hidden strokeWidth={1.75} />
            {t("crm.touch.title")}
          </TouchSheet>
        </>
      }
    >
      {lead.is_active ? null : (
        <Note
          icon={ArchiveX}
          title={t("crm.awayTitle")}
          action={
            <ActionButton change={keep(lead.id, true)} done={t("crm.broughtBack")}>
              <Undo2 aria-hidden strokeWidth={1.75} />
              {t("crm.bringBack")}
            </ActionButton>
          }
        >
          {t("crm.awayHint")}
        </Note>
      )}
      <StagePath t={t} lead={lead} days={inDays} />

      {twins.length > 0 ? (
        <Note icon={UsersRound} title={t("crm.twins")}>
          {twins.map((item, index) => (
            <span key={item.id}>
              {index > 0 ? " · " : null}
              <Link href={`${pages.lead}/${item.id}`} className="font-semibold underline">
                <bdi>{item.name}</bdi>
              </Link>
            </span>
          ))}
        </Note>
      ) : null}
      {same.map((item) => (
        <Note
          key={item.id}
          icon={Store}
          title={<bdi>{item.name}</bdi>}
          action={
            <span className="flex flex-wrap gap-2">
              <Link
                href={`${pages[item.kind]}/${item.id}`}
                className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold underline"
              >
                {t("crm.openIt")}
              </Link>
              {item.taken || lead.became ? null : (
                <JoinButton
                  lead={lead.id}
                  found={{
                    kind: item.kind === "org" ? "org" : "shop",
                    id: item.id,
                    name: item.name,
                  }}
                />
              )}
            </span>
          }
        >
          {item.taken ? t("crm.sameTaken") : t("crm.same")}
        </Note>
      ))}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel
            icon={CalendarPlus}
            colour="amber"
            title={t("crm.tabs.followups")}
            action={
              <EditSheet
                entity="task"
                id={null}
                title={t("crm.tasks.add")}
                hint={lead.name}
                groups={taskFields(t, colleagues)}
                values={{
                  kind: "call",
                  due_at: momentIn(1, about.now),
                  assigned_to: lead.assigned?.id ?? colleagues.find((person) => person.me)?.id,
                }}
                fixed={{ lead_id: lead.id }}
              >
                <CalendarPlus aria-hidden strokeWidth={1.75} />
                {t("crm.tasks.add")}
              </EditSheet>
            }
            flush
          >
            {about.tasks.length === 0 ? (
              <p className="border-t border-glass-line px-4 py-4 text-base text-muted lg:px-5">
                {t(open && lead.stage !== "lost" ? "crm.noNextLong" : "crm.tasks.empty.now")}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
                {about.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    subject={subject}
                    stage={lead.stage}
                    colleagues={colleagues}
                    now={about.now}
                  />
                ))}
              </ul>
            )}
          </Panel>
          <Panel icon={NotebookPen} colour="plum" title={t("crm.story.title")}>
            {about.notes.length === 0 ? (
              <NothingHere icon={NotebookPen} title={t("crm.about.empty")} />
            ) : (
              <Timeline notes={about.notes} />
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Became t={t} lead={lead} areas={areas} mayAdd={mayAdd} />
          <Panel icon={Info} colour="teal" title={t("crm.facts")}>
            <div className="flex flex-col gap-5">
              <ContactLinks
                phone={lead.phone}
                whatsapp={lead.whatsapp}
                lat={lead.lat}
                lng={lead.lng}
              />
              <Facts
                empty="–"
                items={[
                  {
                    label: t("fields.contact_name"),
                    value: lead.contact_name ? <bdi>{lead.contact_name}</bdi> : null,
                  },
                  {
                    label: t("fields.phone"),
                    value: lead.phone ? <PhoneText phone={lead.phone} /> : null,
                  },
                  {
                    label: t("fields.assigned_to"),
                    value: lead.assigned ? <bdi>{lead.assigned.name}</bdi> : t("crm.nobody"),
                  },
                  { label: t("fields.source"), value: t(`options.source.${lead.source}`) },
                  {
                    label: t("fields.expected_monthly_paisa"),
                    value: lead.expected_monthly_paisa
                      ? formatRs(lead.expected_monthly_paisa)
                      : null,
                  },
                  {
                    label: t("crm.addedOn"),
                    value: <span className="num">{formatDate(lead.created_at)}</span>,
                  },
                  {
                    label: t("fields.address_line"),
                    value: lead.address ? <bdi>{lead.address}</bdi> : null,
                    wide: true,
                  },
                  {
                    label: t("fields.lead_note"),
                    value: lead.note ? (
                      <bdi className="block font-normal whitespace-pre-line">{lead.note}</bdi>
                    ) : null,
                    wide: true,
                  },
                ]}
              />
            </div>
          </Panel>
          {lead.is_active ? (
            <ActionButton
              change={keep(lead.id, false)}
              ask={{
                title: t("crm.removeTitle", { name: `\u2068${lead.name}\u2069` }),
                body: t("crm.removeBody"),
                confirm: t("crm.remove"),
                danger: true,
              }}
              done={t("crm.removed")}
              variant="ghost"
              className="self-start text-danger-ink"
            >
              <ArchiveX aria-hidden strokeWidth={1.75} />
              {t("crm.remove")}
            </ActionButton>
          ) : null}
        </div>
      </div>
      <RecentChanges entityId={lead.id} />
    </AdminPage>
  );
}

/** Off the board and out of the numbers, or back again. Nothing is deleted. */
const keep = (id: string, is_active: boolean): Change => ({
  kind: "entity",
  target: { entity: "lead", id },
  patch: { is_active },
});

/** The way to going live as steps, with the one it stands on marked. */
function StagePath({ t, lead, days }: { t: T; lead: LeadPageData; days: number }) {
  const steps = leadStages.filter((stage) => stage !== "lost");
  const at = steps.indexOf(lead.stage as (typeof steps)[number]);
  if (lead.stage === "lost") {
    const Icon = stageIcons.lost;
    return (
      <Note
        icon={Icon}
        tone="danger"
        title={
          lead.lost_reason
            ? t("crm.lostSince", {
                reason: t(`options.lost_reason.${lead.lost_reason}`),
                date: `\u2066${formatDate(lead.stage_since)}\u2069`,
              })
            : t("options.stage.lost")
        }
      >
        {t("crm.lostAgain")}
      </Note>
    );
  }
  return (
    <ol
      aria-label={t("crm.stagesLabel")}
      className="glass-panel flex scrollbar-none overflow-x-auto rounded-xl p-1.5"
    >
      {steps.map((stage, index) => {
        const Icon = index < at ? Check : stageIcons[stage];
        const here = index === at;
        return (
          <li
            key={stage}
            aria-current={here ? "step" : undefined}
            className={cn(
              "flex min-w-28 flex-1 flex-col items-center gap-1 rounded-lg px-2 py-2.5 text-center",
              here ? "bg-primary-soft text-primary-strong" : "text-muted",
              index < at && "text-ink",
            )}
          >
            <Icon aria-hidden className="size-5" strokeWidth={index < at ? 2.25 : 1.75} />
            <span className="text-sm leading-tight font-semibold">
              {t(`options.stage.${stage}`)}
            </span>
            {here ? (
              <span className="num text-xs">
                {days > 0 ? t("crm.hereDays", { days }) : t("crm.hereToday")}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** What it became; or, when they have not signed up themselves, the form that adds them. */
function Became({
  t,
  lead,
  areas,
  mayAdd,
}: {
  t: T;
  lead: LeadPageData;
  areas: Option[];
  mayAdd: boolean;
}) {
  const Icon = kindIcons[lead.kind];
  const dukan = lead.kind === "dukan";
  if (lead.became) {
    const { kind, id, name, status } = lead.became;
    return (
      <Panel icon={Icon} colour="green" title={t(dukan ? "crm.becameDukan" : "crm.becameOrg")}>
        <Link
          href={`${pages[kind]}/${id}`}
          className="glass-chip flex min-h-14 items-center justify-between gap-3 rounded-lg px-4 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0">
            <span
              dir="auto"
              className="block truncate match-parent text-base font-semibold text-ink"
            >
              {name}
            </span>
            {lead.orders_30d !== null ? (
              <span className="num block text-sm text-muted">
                {t("crm.sells", { count: lead.orders_30d })}
              </span>
            ) : null}
          </span>
          <ApprovalTag status={status} />
        </Link>
        {status === "pending" && mayAdd ? (
          <Link
            href="/admin/approvals"
            className="mt-2 inline-flex min-h-11 w-fit items-center rounded-full px-2 text-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("crm.toApprovals")}
          </Link>
        ) : null}
      </Panel>
    );
  }
  if (lead.stage === "lost") return null;
  return (
    <Panel
      icon={Handshake}
      colour="green"
      title={t(dukan ? "crm.makeDukan" : "crm.makeOrg")}
      hint={t("crm.makeHint")}
    >
      {mayAdd ? (
        <EditSheet
          entity={dukan ? "shop" : "org"}
          id={null}
          title={t(dukan ? "crm.makeDukan" : "crm.makeOrg")}
          hint={lead.name}
          groups={dukan ? shopFields(t, areas) : orgFields(t, areas)}
          values={{
            name: lead.name,
            phone: lead.phone,
            area_id: lead.area_id,
            address_line: lead.address,
            lat: lead.lat,
            lng: lead.lng,
            ...(dukan ? { whatsapp: lead.whatsapp, kind: "kirana", tier: "silver" } : {}),
          }}
          goTo={dukan ? "/admin/shops/:id" : "/admin/distributors/:id"}
          variant="primary"
          size="md"
          className="w-full"
        >
          <Icon aria-hidden strokeWidth={1.75} />
          {t("crm.makeOpen")}
        </EditSheet>
      ) : (
        <p className="text-base text-muted">{t("crm.makeOther")}</p>
      )}
    </Panel>
  );
}
