import { type Desk, lookUpDesks as staff } from "../desks";

/**
 * The control panel's menu: what is there, in which group, and which desks may open it. Each
 * group has one colour, so a person finds "Orders" by its place and colour before reading.
 */
export const navGroupIds = ["home", "people", "work", "growth", "control"] as const;
export type AdminNavGroup = (typeof navGroupIds)[number];

export type AdminPageId =
  | "overview"
  | "live"
  | "approvals"
  | "crm"
  | "shops"
  | "distributors"
  | "users"
  | "orders"
  | "quality"
  | "delivery"
  | "riders"
  | "catalog"
  | "promotions"
  | "broadcast"
  | "automatic"
  | "reviews"
  | "control"
  | "content"
  | "support"
  | "money"
  | "reports"
  | "team"
  | "security"
  | "activity";

export type AdminBadge = "approvals" | "orders" | "support" | "crm" | "live";

export type AdminNavItem = {
  id: AdminPageId;
  href: string;
  group: AdminNavGroup;
  /** Any one of these is enough; none means everybody on the team. */
  desks: readonly Desk[];
  badge?: AdminBadge;
};

export const adminNav: readonly AdminNavItem[] = [
  { id: "overview", href: "/admin", group: "home", desks: [] },
  {
    id: "live",
    href: "/admin/live",
    group: "home",
    desks: ["orders", "support", "delivery"],
    badge: "live",
  },
  {
    id: "approvals",
    href: "/admin/approvals",
    group: "people",
    desks: ["people"],
    badge: "approvals",
  },
  {
    id: "crm",
    href: "/admin/crm",
    group: "people",
    // Each desk finds its own tabs there (crm/page.tsx).
    desks: ["crm", "people", "growth", "orders", "support"],
    badge: "crm",
  },
  { id: "shops", href: "/admin/shops", group: "people", desks: staff },
  { id: "distributors", href: "/admin/distributors", group: "people", desks: staff },
  { id: "users", href: "/admin/users", group: "people", desks: staff },
  { id: "orders", href: "/admin/orders", group: "work", desks: staff, badge: "orders" },
  {
    id: "quality",
    href: "/admin/quality",
    group: "work",
    desks: ["people", "orders", "support", "crm"],
  },
  { id: "delivery", href: "/admin/delivery", group: "work", desks: ["delivery"] },
  { id: "riders", href: "/admin/riders", group: "work", desks: ["delivery", "orders", "money"] },
  { id: "catalog", href: "/admin/catalog", group: "work", desks: ["catalog"] },
  {
    id: "support",
    href: "/admin/support",
    group: "work",
    // The chats are for the support desk; the control desk writes the help answers there.
    desks: ["support", "control"],
    badge: "support",
  },
  { id: "promotions", href: "/admin/promotions", group: "growth", desks: ["growth"] },
  { id: "broadcast", href: "/admin/broadcast", group: "growth", desks: ["growth"] },
  { id: "automatic", href: "/admin/automatic", group: "growth", desks: ["growth"] },
  {
    id: "reviews",
    href: "/admin/reviews",
    group: "growth",
    desks: ["growth", "support", "people"],
  },
  { id: "control", href: "/admin/control", group: "control", desks: ["control"] },
  { id: "content", href: "/admin/content", group: "control", desks: ["control"] },
  { id: "money", href: "/admin/money", group: "control", desks: ["money"] },
  { id: "reports", href: "/admin/reports", group: "control", desks: ["money", "growth", "people"] },
  { id: "team", href: "/admin/team", group: "control", desks: ["team"] },
  // Everybody has a PIN and devices of their own there.
  { id: "security", href: "/admin/security", group: "control", desks: [] },
  { id: "activity", href: "/admin/activity", group: "control", desks: [] },
];

/** One colour per group, from the app's own aisle colours. */
export const groupColour: Record<AdminNavGroup, string> = {
  home: "bg-aisle-green",
  people: "bg-aisle-ocean",
  work: "bg-aisle-amber",
  growth: "bg-aisle-plum",
  control: "bg-aisle-teal",
};

export const mayOpen = (item: Pick<AdminNavItem, "desks">, desks: readonly string[]): boolean =>
  item.desks.length === 0 || item.desks.some((desk) => desks.includes(desk));

export const isOpen = (pathname: string, href: string): boolean =>
  href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

/** The home page is the business for an owner and their own work for everybody else. */
export const navWord = (id: AdminPageId, items: readonly Pick<AdminNavItem, "id">[]) =>
  id === "overview" && !items.some((item) => item.id === "team") ? ("mywork" as const) : id;
