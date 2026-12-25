import { CalendarClock, Handshake, Plus } from "lucide-react";
import { getLocale } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { localName } from "@/features/ordering/labels";
import { formatDate } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { areaOptions } from "../core/areas";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { EditSheet } from "../ui/edit-sheet";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { Board } from "./board";
import { getBoard, getColleagues, getLeads, LEADS_PER_PAGE } from "./data";
import { dueState } from "./due";
import { leadFields } from "./fields";
import { leadFilterOf } from "./filter";
import { stageIcons, stageTones } from "./looks";
import { leadKinds, leadSources, type LeadStage, leadStages } from "./schemas";
import { StageBar } from "./stage-bar";
import { taskTitle } from "./task-title";

const path = "/admin/crm";
const views = ["board", "list"] as const;
const columns =
  "lg:gap-x-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)_112px_104px_minmax(0,1.5fr)_minmax(0,1fr)]";

/** "Add a lead", with the boxes that matter first. */
export async function AddLead({ t, tags }: { t: T; tags: string[] }) {
  const [areas, colleagues] = await Promise.all([areaOptions(), getColleagues()]);
  return (
    <EditSheet
      entity="lead"
      id={null}
      title={t("crm.add")}
      hint={t("crm.addHint")}
      groups={leadFields(t, { areas, colleagues, tags })}
      values={{
        kind: "dukan",
        source: "field_visit",
        assigned_to: colleagues.find((person) => person.me)?.id,
      }}
      goTo={`${path}/:id`}
      variant="primary"
      size="md"
    >
      <Plus aria-hidden strokeWidth={1.75} />
      {t("crm.add")}
    </EditSheet>
  );
}

/** Dukans and distributors on their way, as a board or as a list. */
export async function Pipeline({ t, params }: { t: T; params: Params }) {
  const view = oneOf(views, params.view);
  const stage = leadStages.find((item) => item === first(params.stage));
  const page = pageOf(params.page);
  const filter = leadFilterOf(params);
  const [locale, leads, areas, colleagues] = await Promise.all([
    getLocale(),
    view === "board" ? getBoard(filter) : getLeads(filter, stage ?? "all", page),
    areaOptions({ cities: true }),
    getColleagues(),
  ]);
  const filtered = Object.values(filter).some(Boolean);
  const nothing = leads.stages.every((item) => item.count === 0);
  /** The list of one stage; of the one shown already, back to all of them. */
  const stageLinks = (shown: LeadStage | null) =>
    Object.fromEntries(
      leadStages.map((item) => [
        item,
        hrefWith(path, params, { view: "list", stage: item === shown ? null : item, page: null }),
      ]),
    ) as Record<LeadStage, string>;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SearchField label={t("crm.search")} placeholder={t("crm.search")} />
        {/* On a phone they are one row to swipe through, not three rows above the work. */}
        <div className="-mx-3 flex scrollbar-none gap-2 overflow-x-auto px-3 sm:-mx-4 sm:px-4 lg:contents [&>*]:shrink-0">
          <Segments
            className="lg:order-last lg:ms-auto"
            label={t("catalog.viewsLabel")}
            items={views.map((item) => ({
              href: hrefWith(path, params, {
                view: item === "board" ? null : item,
                stage: null,
                page: null,
              }),
              label: t(`crm.views.${item}`),
              active: item === view,
            }))}
          />
          <FilterPick
            param="kind"
            label={t("fields.kind")}
            options={leadKinds.map((kind) => ({ value: kind, label: t(`options.kind.${kind}`) }))}
          />
          <FilterPick param="area" label={t("fields.area_id")} options={areas} />
          <FilterPick
            param="person"
            label={t("fields.assigned_to")}
            options={[
              ...colleagues.map((person) => ({
                value: person.id,
                label: person.me ? t("crm.me", { name: person.name }) : person.name,
              })),
              { value: "nobody", label: t("crm.nobody") },
            ]}
          />
          <FilterPick
            param="source"
            label={t("fields.source")}
            options={leadSources.map((source) => ({
              value: source,
              label: t(`options.source.${source}`),
            }))}
          />
          {leads.tags.length > 0 ? (
            <FilterPick
              param="tag"
              label={t("fields.tags")}
              options={leads.tags.map((tag) => ({ value: tag, label: tag }))}
            />
          ) : null}
        </div>
      </div>
      {nothing ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Handshake}
            title={filtered ? t("crm.noMatch") : t("crm.empty")}
            hint={filtered ? t("shops.noMatchHint") : t("crm.emptyHint")}
          />
        </div>
      ) : view === "board" ? (
        <Board leads={leads} now={leads.now} seeAll={stageLinks(null)} />
      ) : (
        <>
          <StageBar
            stages={leads.stages}
            marked={stage ? [stage] : []}
            hrefs={stageLinks(stage ?? null)}
          />
          {leads.rows.length === 0 ? (
            <div className="glass-panel rounded-xl">
              <NothingHere icon={Handshake} title={t("crm.emptyStage")} />
            </div>
          ) : (
            <LeadList t={t} params={params} leads={leads} page={page} locale={locale} />
          )}
        </>
      )}
    </>
  );
}

function LeadList({
  t,
  params,
  leads,
  page,
  locale,
}: {
  t: T;
  params: Params;
  leads: Awaited<ReturnType<typeof getLeads>>;
  page: number;
  locale: string;
}) {
  return (
    <ListPanel
      label={t("crm.title")}
      columns={columns}
      titles={[
        { label: t("fields.name") },
        { label: t("fields.area_id") },
        { label: t("fields.stage") },
        { label: t("crm.monthly"), end: true },
        { label: t("crm.nextTitle") },
        { label: t("fields.assigned_to") },
      ]}
      footer={
        <Pager path={path} params={params} page={page} size={LEADS_PER_PAGE} total={leads.total} />
      }
    >
      {leads.rows.map((lead) => {
        const area = lead.area
          ? localName({ name: lead.area, name_ur: lead.area_ur }, locale)
          : null;
        const late = lead.next !== null && dueState(lead.next.due_at, leads.now) === "late";
        return (
          <PlainRow key={lead.id} columns={columns}>
            <RowLink href={`${path}/${lead.id}`}>
              <span
                dir="auto"
                className="block truncate match-parent text-base font-semibold text-ink"
              >
                {lead.name}
              </span>
              <span className="flex min-w-0 text-sm text-muted">
                <span dir="auto" className="max-w-full shrink-0 truncate">
                  {lead.contact_name ?? t(`options.kind.${lead.kind}`)}
                </span>
                {area ? (
                  <>
                    <span className="shrink-0 px-1 lg:hidden">·</span>
                    <span dir="auto" className="min-w-0 truncate lg:hidden">
                      {area}
                    </span>
                  </>
                ) : null}
              </span>
            </RowLink>
            <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
              {area ?? "–"}
            </span>
            <span className="flex max-lg:justify-end">
              <StatusBadge tone={stageTones[lead.stage]} icon={stageIcons[lead.stage]}>
                {t(`options.stage.${lead.stage}`)}
              </StatusBadge>
            </span>
            <span className="num hidden text-end text-base text-ink lg:block">
              {lead.expected_monthly_paisa ? formatRs(lead.expected_monthly_paisa) : "–"}
            </span>
            <span
              className={`flex min-w-0 items-center gap-1.5 text-sm max-lg:col-span-2 ${late ? "font-semibold text-danger-ink" : "text-muted"}`}
            >
              {lead.next ? (
                <>
                  <CalendarClock aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                  <span className="num shrink-0">{formatDate(lead.next.due_at)}</span>
                  <span dir="auto" className="min-w-0 truncate font-normal">
                    {taskTitle(t, lead.next)}
                  </span>
                </>
              ) : (
                <span className="max-lg:hidden">–</span>
              )}
            </span>
            <span className="hidden min-w-0 lg:block">
              <span dir="auto" className="block truncate match-parent text-base text-ink">
                {lead.assigned?.name ?? t("crm.nobody")}
              </span>
              <span className="block truncate text-sm text-muted">
                <Ago value={lead.last_touch_at ?? lead.created_at} />
              </span>
            </span>
          </PlainRow>
        );
      })}
    </ListPanel>
  );
}
