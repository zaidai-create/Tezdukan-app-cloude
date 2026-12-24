/**
 * Desks: the parts of the control panel a team member may use. An owner has all of them and
 * `team`; the database checks them again in every function (private.require_desk).
 */
export const desks = [
  "people",
  "orders",
  "delivery",
  "catalog",
  "growth",
  "crm",
  "control",
  "support",
  "money",
] as const;
export type AssignableDesk = (typeof desks)[number];
export type Desk = AssignableDesk | "team";

/** Look dukans, companies, people and orders up (private.may_look_up). */
export const lookUpDesks = ["people", "orders", "support", "money", "crm"] as const;

/** Ready-made roles from the owner's design; any mix of desks also works. */
export const deskPresets = {
  operations: ["people", "orders", "delivery", "catalog"],
  support: ["orders", "support"],
  finance: ["money", "orders"],
  content: ["catalog", "growth", "control"],
  sales: ["crm"],
} as const satisfies Record<string, readonly AssignableDesk[]>;
export type DeskPreset = keyof typeof deskPresets;
