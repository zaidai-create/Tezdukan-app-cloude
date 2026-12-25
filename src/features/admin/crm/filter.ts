import { first, idOf, type Params } from "../core/params";
import type { LeadFilter } from "./data";
import { leadKinds, leadSources } from "./schemas";

/** The filters of the board, from the address. The page and its Excel file read the same ones. */
export const leadFilterOf = (params: Params): LeadFilter => ({
  query: first(params.q)?.trim() || undefined,
  kind: leadKinds.find((kind) => kind === first(params.kind)),
  area: idOf(params.area),
  source: leadSources.find((source) => source === first(params.source)),
  person: first(params.person) === "nobody" ? "nobody" : idOf(params.person),
  tag: first(params.tag)?.slice(0, 24) || undefined,
});
