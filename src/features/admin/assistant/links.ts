import type { Desk } from "../desks";
import { type AdminJump, adminJumps } from "../shell/jumps";
import { adminNav, type AdminPageId, mayOpen } from "../shell/nav";
import type { RefKind } from "./veil";

/** Where a record is seen in the panel. Null: it has no page of its own. */
export function recordHref(kind: RefKind, id: string): string | null {
  switch (kind) {
    case "shop":
      return `/admin/shops/${id}`;
    case "org":
      return `/admin/distributors/${id}`;
    case "person":
      return `/admin/users/${id}`;
    case "order":
      return `/admin/orders/${id.replace(":", "/")}`;
    case "product":
      return `/admin/catalog/${id}`;
    case "lead":
      return `/admin/crm/${id}`;
    case "rider":
      return `/admin/riders/${id}`;
    case "chat":
      return `/admin/support/${id}`;
    case "area":
      return `/admin/delivery?area=${id}`;
    case "category":
      return "/admin/catalog?tab=categories";
    case "brand":
      return "/admin/catalog?tab=brands";
    case "coupon":
      return "/admin/promotions?tab=coupons";
    case "banner":
    case "scheme":
      return "/admin/promotions";
    case "review":
      return "/admin/reviews";
    case "task":
      return "/admin/crm?tab=followups";
    default:
      return null;
  }
}

/** The record a page of the panel is about, so "this dukan" works. */
export function recordOf(path: string): { kind: RefKind; id: string } | null {
  const [, kind, id, more] =
    /^\/admin\/([a-z]+)\/([0-9a-z-]+)(?:\/([0-9a-f-]{36}))?/.exec(path) ?? [];
  const uuid = /^[0-9a-f-]{36}$/;
  if (kind === "orders" && more && (id === "customer" || id === "b2b")) {
    return { kind: "order", id: `${id}:${more}` };
  }
  const kinds: Record<string, RefKind> = {
    shops: "shop",
    distributors: "org",
    users: "person",
    catalog: "product",
    crm: "lead",
    riders: "rider",
    support: "chat",
  };
  const found = kind ? kinds[kind] : undefined;
  return found && id && uuid.test(id) ? { kind: found, id } : null;
}

export type Place = { id: string; href: string } & (
  { nav: AdminPageId } | { jump: AdminJump["id"] }
);

/** Every page and single setting this person may open, by a short name. */
export const placesFor = (desks: readonly string[]): Place[] => [
  ...adminNav
    .filter((item) => mayOpen(item, desks))
    .map((item) => ({ id: item.id, href: item.href, nav: item.id })),
  ...adminJumps
    .filter((jump) => jump.desk === null || desks.includes(jump.desk satisfies Desk))
    .map((jump) => ({ id: jump.id, href: jump.href, jump: jump.id })),
];
