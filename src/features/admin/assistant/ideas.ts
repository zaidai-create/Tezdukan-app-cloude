import type { Desk } from "../desks";
import { recordOf } from "./links";
import type { RefKind } from "./veil";

/**
 * Things to ask, so nobody faces an empty box: first about the page that is open, then what this
 * person's desks can do. Words: admin.tez.ideas.
 */
export const aboutIdeas = ["shop", "org", "person", "order", "product", "lead", "rider"] as const;
type AboutIdea = (typeof aboutIdeas)[number];

const deskIdeas = [
  { id: "today", desk: "money" },
  { id: "late", desk: "orders" },
  { id: "chats", desk: "support" },
  { id: "leads", desk: "crm" },
  { id: "best", desk: "people" },
  { id: "coupon", desk: "growth" },
  { id: "message", desk: "growth" },
  { id: "fee", desk: "delivery" },
  { id: "close", desk: "control" },
  { id: "price", desk: "catalog" },
] as const satisfies readonly { id: string; desk: Desk }[];
export type Idea = `about.${AboutIdea}` | "waiting" | (typeof deskIdeas)[number]["id"];

const isAbout = (kind: RefKind | undefined): kind is AboutIdea =>
  (aboutIdeas as readonly string[]).includes(kind ?? "");

export function ideasFor(path: string, desks: readonly string[], most = 5): Idea[] {
  const kind = recordOf(path)?.kind;
  return [
    ...(isAbout(kind) ? [`about.${kind}` as const] : []),
    "waiting" as const,
    ...deskIdeas.filter((idea) => desks.includes(idea.desk)).map((idea) => idea.id),
  ].slice(0, most);
}
