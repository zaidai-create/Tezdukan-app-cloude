import type { Desk } from "../desks";

/**
 * Single settings the Ctrl+K search can jump to, so nobody has to remember which page holds
 * "maintenance" or "delivery fee". The label and extra search words are in messages
 * (admin.jumps).
 */
/** `desk` null: for everybody on the team. */
export type AdminJump = { id: JumpId; href: string; desk: Desk | null };
export type JumpId =
  | "maintenance"
  | "ordering"
  | "hours"
  | "announcement"
  | "homeSections"
  | "supportContact"
  | "androidVersion"
  | "features"
  | "deliveryFee"
  | "rushHour"
  | "areas"
  | "commission"
  | "coupons"
  | "banners"
  | "words"
  | "legalPages"
  | "planned"
  | "health"
  | "newLeads"
  | "followups"
  | "customerGroups"
  | "crmResults"
  | "orderTimes"
  | "liveMap"
  | "scores"
  | "orderLimits"
  | "helpAnswers"
  | "readyAnswers"
  | "careTeam"
  | "careRules"
  | "pin"
  | "devices"
  | "teamPins"
  | "lockRules"
  | "autoCoupons"
  | "autoCalls"
  | "autoDues"
  | "comeBack"
  | "busyHours"
  | "riderMap"
  | "riderCash"
  | "riderRules"
  | "uploadProducts"
  | "uploadLeads";

export const adminJumps: readonly AdminJump[] = [
  { id: "ordering", href: "/admin/control#ordering", desk: "control" },
  { id: "hours", href: "/admin/control#ordering", desk: "control" },
  { id: "maintenance", href: "/admin/control#maintenance", desk: "control" },
  { id: "announcement", href: "/admin/control#announcement", desk: "control" },
  { id: "homeSections", href: "/admin/control#home", desk: "control" },
  { id: "features", href: "/admin/control#features", desk: "control" },
  { id: "supportContact", href: "/admin/control#support", desk: "control" },
  { id: "androidVersion", href: "/admin/control#android", desk: "control" },
  { id: "deliveryFee", href: "/admin/delivery#defaults", desk: "delivery" },
  { id: "areas", href: "/admin/delivery#areas", desk: "delivery" },
  { id: "rushHour", href: "/admin/delivery#rush", desk: "delivery" },
  { id: "commission", href: "/admin/money#rate", desk: "money" },
  { id: "coupons", href: "/admin/promotions?tab=coupons", desk: "growth" },
  { id: "banners", href: "/admin/promotions", desk: "growth" },
  { id: "words", href: "/admin/content?tab=words", desk: "control" },
  { id: "legalPages", href: "/admin/content", desk: "control" },
  { id: "planned", href: "/admin/activity?tab=schedule", desk: "control" },
  { id: "health", href: "/admin/activity?tab=system", desk: "control" },
  { id: "newLeads", href: "/admin/crm", desk: "crm" },
  { id: "followups", href: "/admin/crm?tab=followups", desk: "crm" },
  { id: "customerGroups", href: "/admin/crm?tab=customers", desk: "crm" },
  { id: "crmResults", href: "/admin/crm?tab=results", desk: "crm" },
  { id: "orderTimes", href: "/admin/live?tab=rules", desk: "orders" },
  { id: "liveMap", href: "/admin/live?tab=map", desk: "orders" },
  { id: "scores", href: "/admin/quality", desk: "orders" },
  { id: "orderLimits", href: "/admin/quality?tab=rules#limits", desk: "orders" },
  { id: "helpAnswers", href: "/admin/support?tab=questions", desk: "control" },
  { id: "readyAnswers", href: "/admin/support?tab=replies", desk: "support" },
  { id: "careTeam", href: "/admin/support?tab=team", desk: "support" },
  { id: "careRules", href: "/admin/support?tab=rules", desk: "control" },
  { id: "pin", href: "/admin/security#pin", desk: null },
  { id: "devices", href: "/admin/security#devices", desk: null },
  { id: "teamPins", href: "/admin/security?tab=team", desk: "team" },
  { id: "lockRules", href: "/admin/security?tab=rules", desk: "team" },
  { id: "autoCoupons", href: "/admin/automatic", desk: "growth" },
  { id: "autoCalls", href: "/admin/automatic#dukan_new", desk: "growth" },
  { id: "autoDues", href: "/admin/automatic#dues", desk: "growth" },
  { id: "comeBack", href: "/admin/reports?view=customers", desk: "growth" },
  { id: "busyHours", href: "/admin/reports?view=customers", desk: "growth" },
  { id: "riderMap", href: "/admin/riders", desk: "delivery" },
  { id: "riderCash", href: "/admin/riders?tab=riders", desk: "money" },
  { id: "riderRules", href: "/admin/riders?tab=rules", desk: "delivery" },
  { id: "uploadProducts", href: "/admin/catalog/upload", desk: "catalog" },
  { id: "uploadLeads", href: "/admin/crm/upload", desk: "crm" },
];
