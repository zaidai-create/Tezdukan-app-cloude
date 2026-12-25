import type { getTranslations } from "next-intl/server";
import type { FieldSpec, Option } from "../core/fields";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** The groups that say how the team works (table team_settings), for the pages that hold them. */
export const teamGroups = [
  "speed",
  "rush",
  "customers",
  "limits",
  "quality",
  "rules",
  "riders",
  "care",
  "security",
] as const;
export type TeamGroup = (typeof teamGroups)[number];

/** Their boxes, in words. Limits match private.team_setting_spec(). */
export function teamSpecs(t: T, { areas = [] }: { areas?: Option[] } = {}) {
  const f = (name: string) => t(`settings.fields.${name}` as "settings.fields.ordering.opens_at");
  const h = (name: string) => t(`settings.hints.${name}` as "settings.hints.ordering.hours");
  const hintOf = (name: string) =>
    t.has(`settings.hints.${name}` as "settings.hints.ordering.hours") ? h(name) : undefined;

  const sw = (group: TeamGroup, name: string): FieldSpec => ({
    kind: "switch",
    name,
    label: f(`${group}.${name}`),
    hint: hintOf(`${group}.${name}`),
  });
  const rupees = (group: TeamGroup, name: string, more: Partial<FieldSpec> = {}): FieldSpec => ({
    kind: "rupees",
    name,
    label: f(`${group}.${name}`),
    hint: hintOf(`${group}.${name}`),
    required: true,
    half: true,
    ...(more as object),
  });
  const number = (
    group: TeamGroup,
    name: string,
    suffix: string | undefined,
    min: number,
    max: number,
    more: { required?: boolean; scale?: number; decimals?: number; placeholder?: string } = {},
  ): FieldSpec => ({
    kind: "number",
    name,
    label: f(`${group}.${name}`),
    hint: hintOf(`${group}.${name}`),
    suffix,
    min,
    max,
    required: true,
    half: true,
    ...more,
  });
  const [minutes, days, orders] = [t("units.minutes"), t("units.days"), t("units.orders")];
  const open = { required: false, placeholder: t("settings.noLimit") };
  const never = { required: false, placeholder: t("settings.never") };

  return {
    speed: [
      number("speed", "accept_minutes", minutes, 1, 240),
      number("speed", "pack_minutes", minutes, 1, 480),
      number("speed", "road_minutes", minutes, 1, 480),
      sw("speed", "remind_dukan"),
      sw("speed", "tell_team"),
      number("speed", "cancel_minutes", minutes, 10, 1440, never),
      number("speed", "pause_after", orders, 2, 20, never),
    ],
    rush: [
      sw("rush", "on"),
      rupees("rush", "extra_fee_paisa"),
      number("rush", "extra_minutes", minutes, 0, 240),
      {
        kind: "moment",
        name: "ends_at",
        label: f("rush.ends_at"),
        hint: h("rush.ends_at"),
        half: true,
      },
      {
        kind: "many",
        name: "area_ids",
        label: f("rush.area_ids"),
        options: areas,
        all: t("deliveryPage.rush.everywhere"),
        half: true,
      },
    ],
    customers: [
      number("customers", "new_days", days, 1, 90),
      number("customers", "regular_orders", orders, 2, 100),
      number("customers", "vip_orders", orders, 2, 500),
      rupees("customers", "vip_spend_paisa"),
      number("customers", "quiet_days", days, 3, 180),
      number("customers", "lost_days", days, 7, 365),
    ],
    limits: [
      number("limits", "open_orders", orders, 1, 50, open),
      number("limits", "cancelled_orders", orders, 1, 50, open),
      rupees("limits", "first_order_paisa", open as Partial<FieldSpec>),
      rupees("limits", "order_paisa", open as Partial<FieldSpec>),
      rupees("limits", "gift_paisa"),
    ],
    quality: [
      number("quality", "good_score", undefined, 2, 100),
      number("quality", "poor_score", undefined, 1, 99),
      number("quality", "least_orders", orders, 1, 100),
      sw("quality", "show_dukan"),
    ],
    rules: [
      sw("rules", "welcome_on"),
      rupees("rules", "welcome_paisa"),
      rupees("rules", "welcome_min_paisa"),
      number("rules", "welcome_days", days, 1, 90),
      sw("rules", "back_on"),
      number("rules", "back_after_days", days, 7, 180),
      rupees("rules", "back_paisa"),
      rupees("rules", "back_min_paisa"),
      number("rules", "back_days", days, 1, 90),
      sw("rules", "thanks_on"),
      number("rules", "thanks_every", orders, 2, 100),
      rupees("rules", "thanks_paisa"),
      rupees("rules", "thanks_min_paisa"),
      number("rules", "thanks_days", days, 1, 90),
      sw("rules", "dukan_new_on"),
      number("rules", "dukan_new_days", days, 1, 30),
      sw("rules", "dukan_quiet_on"),
      number("rules", "dukan_quiet_days", days, 2, 90),
      sw("rules", "review_on"),
      number("rules", "review_stars", t("units.stars"), 1, 3),
      sw("rules", "dues_on"),
      rupees("rules", "dues_over_paisa"),
      number("rules", "dues_every_days", days, 1, 90),
    ],
    riders: [
      sw("riders", "on"),
      {
        kind: "choice",
        name: "assign",
        label: f("riders.assign"),
        required: true,
        options: (["team", "auto"] as const).map((value) => ({
          value,
          label: t(`settings.options.assign.${value}`),
        })),
      },
      {
        kind: "choice",
        name: "which",
        label: f("riders.which"),
        required: true,
        options: (["asked", "all"] as const).map((value) => ({
          value,
          label: t(`settings.options.which.${value}`),
        })),
      },
      number("riders", "accept_minutes", minutes, 1, 30),
      number("riders", "jobs", orders, 1, 6),
      number("riders", "reach_m", t("units.km"), 0.5, 50, { scale: 1000, decimals: 1 }),
      rupees("riders", "pay_paisa"),
      rupees("riders", "cash_limit_paisa"),
    ],
    care: [
      number("care", "answer_minutes", minutes, 1, 240),
      {
        kind: "choice",
        name: "share",
        label: f("care.share"),
        hint: h("care.share"),
        required: true,
        options: (["open", "turn"] as const).map((value) => ({
          value,
          label: t(`settings.options.share.${value}`),
        })),
      },
      sw("care", "see_all"),
      sw("care", "ask_stars"),
      number("care", "finish_hours", t("units.hours"), 1, 720, never),
    ],
    security: [
      number("security", "lock_minutes", minutes, 2, 240),
      number("security", "password_hours", t("units.hours"), 1, 72),
      number("security", "pin_minutes", minutes, 1, 60),
      {
        kind: "choice",
        name: "files",
        label: f("security.files"),
        hint: h("security.files"),
        required: true,
        options: (["owners", "desks"] as const).map((value) => ({
          value,
          label: t(`settings.options.files.${value}`),
        })),
      },
      sw("security", "approve_devices"),
      sw("security", "hours_on"),
      {
        kind: "time",
        name: "hours_from",
        label: f("security.hours_from"),
        required: true,
        half: true,
      },
      { kind: "time", name: "hours_to", label: f("security.hours_to"), required: true, half: true },
      sw("security", "assistant"),
    ],
  } satisfies Record<TeamGroup, FieldSpec[]>;
}
