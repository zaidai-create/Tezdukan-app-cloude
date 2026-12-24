import type { getTranslations } from "next-intl/server";
import { homeSectionIds } from "@/lib/platform/schema";
import type { FieldSpec, Option } from "../core/fields";
import type { SettingRow } from "./data";
import type { DraftGroup, DraftGroups } from "./draft";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** Places in the app a tap can lead to. */
export function placesFor(t: T): Option[] {
  return [
    { value: "/", label: t("places.home") },
    { value: "/categories", label: t("places.categories") },
    { value: "/shops", label: t("places.shops") },
    { value: "/orders", label: t("places.orders") },
    { value: "/cart", label: t("places.cart") },
    { value: "/account/support", label: t("places.support") },
    { value: "/register", label: t("places.registerDukan") },
  ];
}

type BuiltIn = {
  support: Record<"whatsapp" | "phone" | "email" | "hours", string | null>;
  android: { code: number; name: string; url: string };
};

const three = (
  t: T,
  group: "ordering" | "maintenance" | "announcement",
  base: "message" | "text",
  max: number,
): FieldSpec[] =>
  (["en", "ur", "rl"] as const).map((tongue) => ({
    kind: "long",
    name: `${base}_${tongue}`,
    label: t(`settings.fields.${group}.${base}_${tongue}` as "settings.fields.ordering.message_en"),
    max,
    rows: 2,
    dir: tongue === "ur" ? "rtl" : "ltr",
  }));

/** The boxes of each group of settings, in words. Limits match private.setting_spec(). */
export function settingSpecs(t: T, built: BuiltIn): Record<string, FieldSpec[]> {
  const f = (name: string) => t(`settings.fields.${name}` as "settings.fields.ordering.opens_at");
  const h = (name: string) => t(`settings.hints.${name}` as "settings.hints.ordering.hours");
  const now = (value: string | null, hint?: string) =>
    [hint, value ? t("settings.hints.support.builtIn", { value }) : null].filter(Boolean).join(" ");
  const sw = (group: string, name: string): FieldSpec => ({
    kind: "switch",
    name,
    label: f(`${group}.${name}`),
    hint: h(`${group}.${name}`),
  });
  return {
    ordering: [
      sw("ordering", "customer_orders"),
      sw("ordering", "stock_orders"),
      { kind: "time", name: "opens_at", label: f("ordering.opens_at"), half: true },
      { kind: "time", name: "closes_at", label: f("ordering.closes_at"), half: true },
      ...three(t, "ordering", "message", 200),
    ],
    maintenance: [
      sw("maintenance", "on"),
      {
        kind: "moment",
        name: "back_at",
        label: f("maintenance.back_at"),
        hint: h("maintenance.back_at"),
      },
      ...three(t, "maintenance", "message", 300),
    ],
    announcement: [
      sw("announcement", "on"),
      {
        kind: "choice",
        name: "tone",
        label: f("announcement.tone"),
        required: true,
        options: (["info", "offer", "warning"] as const).map((value) => ({
          value,
          label: t(`settings.options.tone.${value}`),
        })),
      },
      ...three(t, "announcement", "text", 200),
      {
        kind: "chips",
        name: "audiences",
        label: f("announcement.audiences"),
        required: true,
        options: (["customer", "dukandar", "distributor", "website"] as const).map((value) => ({
          value,
          label: t(`settings.options.audiences.${value}`),
        })),
      },
      {
        kind: "link",
        name: "link",
        label: f("announcement.link"),
        none: t("places.none"),
        places: placesFor(t),
      },
      {
        kind: "moment",
        name: "starts_at",
        label: f("announcement.starts_at"),
        hint: h("announcement.starts_at"),
        half: true,
      },
      {
        kind: "moment",
        name: "ends_at",
        label: f("announcement.ends_at"),
        hint: h("announcement.ends_at"),
        half: true,
      },
    ],
    home: [
      {
        kind: "sections",
        name: "sections",
        label: f("home.sections"),
        options: homeSectionIds.map((value) => ({ value, label: t(`control.sections.${value}`) })),
      },
    ],
    features: [
      sw("features", "google_sign_in"),
      sw("features", "assistant"),
      sw("features", "launch_ad"),
      sw("features", "new_dukans"),
      sw("features", "new_distributors"),
    ],
    support: [
      {
        kind: "phone",
        name: "whatsapp",
        label: f("support.whatsapp"),
        hint: now(built.support.whatsapp, h("support.whatsapp")),
        half: true,
      },
      { kind: "phone", name: "phone", label: f("support.phone"), half: true },
      { kind: "text", name: "email", label: f("support.email"), max: 200, dir: "ltr", half: true },
      {
        kind: "text",
        name: "hours",
        label: f("support.hours"),
        hint: h("support.hours"),
        max: 80,
        half: true,
      },
    ],
    android: [
      {
        kind: "number",
        name: "latest_code",
        label: f("android.latest_code"),
        hint: t("settings.hints.android.latest_code", { code: String(built.android.code) }),
        min: 1,
        max: 1_000_000,
        half: true,
      },
      {
        kind: "text",
        name: "latest_name",
        label: f("android.latest_name"),
        hint: t("settings.hints.android.latest_name", { name: built.android.name }),
        max: 20,
        dir: "ltr",
        half: true,
      },
      {
        kind: "text",
        name: "download_url",
        label: f("android.download_url"),
        hint: t("settings.hints.android.download_url", { url: built.android.url }),
        max: 300,
        dir: "ltr",
        placeholder: "https://",
      },
      {
        kind: "number",
        name: "min_code",
        label: f("android.min_code"),
        hint: h("android.min_code"),
        min: 1,
        max: 1_000_000,
        half: true,
      },
    ],
    delivery: [
      {
        kind: "choice",
        name: "decided_by",
        label: f("delivery.decided_by"),
        required: true,
        options: (["dukan", "platform"] as const).map((value) => ({
          value,
          label: t(`settings.options.decided_by.${value}`),
        })),
      },
      {
        kind: "rupees",
        name: "fee_paisa",
        label: f("delivery.fee_paisa"),
        required: true,
        half: true,
      },
      {
        kind: "rupees",
        name: "free_above_paisa",
        label: f("delivery.free_above_paisa"),
        hint: h("delivery.free_above_paisa"),
        required: true,
        half: true,
      },
      {
        kind: "rupees",
        name: "min_order_paisa",
        label: f("delivery.min_order_paisa"),
        required: true,
        half: true,
      },
      {
        kind: "number",
        name: "eta_minutes",
        label: f("delivery.eta_minutes"),
        suffix: t("units.minutes"),
        min: 5,
        max: 240,
        required: true,
        half: true,
      },
    ],
    money: [
      {
        kind: "number",
        name: "commission_bps",
        label: f("money.commission_bps"),
        suffix: "%",
        scale: 100,
        decimals: 2,
        min: 0,
        max: 30,
        required: true,
        half: true,
      },
    ],
    flags: [sw("flags", "auto_approve_registrations"), sw("flags", "sindhi_ui")],
  };
}

export function draftGroup(
  specs: FieldSpec[] | undefined,
  row: SettingRow | undefined,
): DraftGroup {
  return { specs: specs ?? [], value: row?.value ?? {}, canEdit: row?.can_edit ?? false };
}

/** Only the groups a page shows. */
export function draftGroups(
  keys: readonly string[],
  specs: Record<string, FieldSpec[]>,
  rows: Record<string, SettingRow>,
): DraftGroups {
  return Object.fromEntries(keys.map((key) => [key, draftGroup(specs[key], rows[key])]));
}
