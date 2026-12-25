import "server-only";
import { cache } from "react";
import { read } from "../core/rpc";
import {
  aboutSchema,
  colleaguesSchema,
  type CustomerGroup,
  type FollowupView,
  followupsSchema,
  groupPeopleSchema,
  groupsSchema,
  knownTagsSchema,
  leadPageSchema,
  leadsSchema,
  resultsSchema,
  type SubjectKind,
} from "./schemas";

/** Cards shown in one column of the board before "See all". */
export const CARDS_PER_STAGE = 40;
export const LEADS_PER_PAGE = 40;
export const TASKS_PER_PAGE = 50;
export const PEOPLE_PER_PAGE = 40;

export type LeadFilter = {
  query?: string;
  kind?: string;
  area?: string | null;
  source?: string;
  /** Someone's id, or "nobody". */
  person?: string | null;
  tag?: string;
};

const filterArgs = ({ query, kind, area, source, person, tag }: LeadFilter) => ({
  p_query: query,
  p_kind: kind,
  p_area: area,
  p_source: source,
  p_assigned: person === "nobody" ? undefined : person,
  p_nobody: person === "nobody",
  p_tag: tag,
});

/** The board: the first cards of every stage; of what is over, the last 30 days. */
export const getBoard = async (filter: LeadFilter) => {
  const board = await read(
    "admin_leads",
    { ...filterArgs(filter), p_limit: CARDS_PER_STAGE },
    leadsSchema,
  );
  return { ...board, now: Date.now() };
};

/** The same leads as a list, one stage or all of them. */
export const getLeads = async (
  filter: LeadFilter,
  stage: string,
  page: number,
  size = LEADS_PER_PAGE,
) => {
  const list = await read(
    "admin_leads",
    { ...filterArgs(filter), p_stage: stage, p_limit: size, p_offset: (page - 1) * size },
    leadsSchema,
  );
  return { ...list, now: Date.now() };
};

export const getLead = (id: string) => read("admin_lead", { p_id: id }, leadPageSchema);

/** `now` goes along: whether something is late is decided once, when it was read. */
export const getAbout = cache(async (subject: SubjectKind, id: string) => {
  const about = await read("admin_about", { p_subject: subject, p_id: id }, aboutSchema);
  return { ...about, now: Date.now() };
});

/** The people work can be given to; the reader first. Once per request. */
export const getColleagues = cache(() => read("admin_colleagues", {}, colleaguesSchema));

/** Tags in use, the most used first, to choose from while typing one. */
export const getKnownTags = cache((subject: SubjectKind) =>
  read("admin_crm_tags", { p_subject: subject }, knownTagsSchema),
);

export const getFollowups = async (view: FollowupView, mine: boolean, page: number) => {
  const list = await read(
    "admin_followups",
    {
      p_view: view,
      p_mine: mine,
      p_limit: TASKS_PER_PAGE,
      p_offset: (page - 1) * TASKS_PER_PAGE,
    },
    followupsSchema,
  );
  return { ...list, now: Date.now() };
};

export const getGroups = () => read("admin_groups", {}, groupsSchema);

export const getGroupPeople = (
  filter: { group: CustomerGroup | null; tag?: string; query?: string; sort: string },
  page: number,
  size = PEOPLE_PER_PAGE,
) =>
  read(
    "admin_group_people",
    {
      p_group: filter.group,
      p_tag: filter.tag,
      p_query: filter.query,
      p_sort: filter.sort,
      p_limit: size,
      p_offset: (page - 1) * size,
    },
    groupPeopleSchema,
  );

export const getResults = (period: { from: string; to: string }) =>
  read("admin_crm_results", { p_from: period.from, p_to: period.to }, resultsSchema);
