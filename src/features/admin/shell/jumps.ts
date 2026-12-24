import type { Desk } from "../desks";

/**
 * Single settings the Ctrl+K search can jump to, so nobody has to remember which page holds
 * "maintenance" or "delivery fee". The label and extra search words are in messages
 * (admin.jumps).
 */
export type AdminJump = { id: JumpId; href: string; desk: Desk };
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
  | "areas"
  | "commission"
  | "coupons"
  | "banners"
  | "words"
  | "legalPages"
  | "planned"
  | "health";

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
  { id: "commission", href: "/admin/money#rate", desk: "money" },
  { id: "coupons", href: "/admin/promotions?tab=coupons", desk: "growth" },
  { id: "banners", href: "/admin/promotions", desk: "growth" },
  { id: "words", href: "/admin/content?tab=words", desk: "control" },
  { id: "legalPages", href: "/admin/content", desk: "control" },
  { id: "planned", href: "/admin/activity?tab=schedule", desk: "control" },
  { id: "health", href: "/admin/activity?tab=system", desk: "control" },
];
