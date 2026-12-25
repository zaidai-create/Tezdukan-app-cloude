import type { getTranslations } from "next-intl/server";
import { brandThemes } from "@/features/store-design/schemas";
import type { FieldGroup, Option } from "../core/fields";
import type { Terms } from "../delivery/fees";
import { termFields } from "../delivery/term-fields";

export type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

export const shopKinds = [
  "kirana",
  "general_store",
  "mini_mart",
  "wholesale",
  "medical",
  "bakery",
  "other",
] as const;
export const shopTiers = ["silver", "gold", "platinum"] as const;

export const themeOptions = (t: T): Option[] =>
  brandThemes.map((theme) => ({ value: theme, label: t(`options.theme.${theme}`) }));

/** Who the dukan is and where it stands. The same boxes add a new one. */
export function shopFields(t: T, areas: Option[]): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "photo",
          name: "photo_path",
          label: t("fields.photo_path"),
          hint: t("shops.photoHint"),
          bucket: "shop-media",
          folder: "platform",
          shape: "wide",
        },
        { kind: "text", name: "name", label: t("fields.name"), max: 120, required: true },
        {
          kind: "phone",
          name: "phone",
          label: t("fields.phone"),
          hint: t("shops.phoneHint"),
          required: true,
          half: true,
        },
        {
          kind: "phone",
          name: "whatsapp",
          label: t("fields.whatsapp"),
          hint: t("shops.whatsappHint"),
          half: true,
        },
        {
          kind: "choice",
          name: "kind",
          label: t("fields.kind"),
          options: shopKinds.map((kind) => ({ value: kind, label: t(`options.kind.${kind}`) })),
          half: true,
        },
        {
          kind: "choice",
          name: "tier",
          label: t("fields.tier"),
          hint: t("shops.tierHint"),
          options: shopTiers.map((tier) => ({ value: tier, label: t(`options.tier.${tier}`) })),
          half: true,
        },
      ],
    },
    {
      title: t("shops.place"),
      hint: t("shops.placeHint"),
      fields: [
        {
          kind: "pick",
          name: "area_id",
          label: t("fields.area_id"),
          options: areas,
          required: true,
        },
        {
          kind: "text",
          name: "address_line",
          label: t("fields.address_line"),
          max: 300,
          required: true,
        },
        { kind: "spot", name: "lat", lng: "lng", label: t("shops.pin"), required: true },
      ],
    },
    {
      title: t("shops.more"),
      fields: [
        {
          kind: "long",
          name: "description",
          label: t("fields.description"),
          hint: t("shops.aboutHint"),
          max: 500,
          rows: 3,
        },
        { kind: "text", name: "ntn", label: t("fields.ntn"), dir: "ltr", max: 40, half: true },
        { kind: "text", name: "strn", label: t("fields.strn"), dir: "ltr", max: 40, half: true },
      ],
    },
  ];
}

/** The words and the colour of the dukan's own page in the app. */
export const lookFields = (t: T): FieldGroup[] => [
  {
    fields: [
      {
        kind: "text",
        name: "tagline",
        label: t("fields.tagline"),
        hint: t("shops.taglineHint"),
        max: 120,
      },
      {
        kind: "long",
        name: "announcement",
        label: t("fields.announcement"),
        hint: t("shops.announcementHint"),
        max: 280,
        rows: 2,
      },
      { kind: "choice", name: "theme", label: t("fields.theme"), options: themeOptions(t) },
    ],
  },
];

export const hoursFields = (t: T): FieldGroup[] => [
  {
    fields: [
      { kind: "hours", name: "timings", label: t("fields.timings") },
      {
        kind: "switch",
        name: "accept_orders_when_closed",
        label: t("fields.accept_orders_when_closed"),
        hint: t("shops.whileClosedHint"),
      },
    ],
  },
];

export const reachFields = (t: T): FieldGroup[] => [
  {
    fields: [
      {
        kind: "switch",
        name: "serves_all_city",
        label: t("fields.serves_all_city"),
        hint: t("shops.wholeCityHint"),
      },
      {
        kind: "number",
        name: "delivery_radius_m",
        label: t("fields.delivery_radius_m"),
        hint: t("shops.radiusHint"),
        suffix: t("units.km"),
        scale: 1000,
        decimals: 1,
        min: 0.1,
        max: 100,
        required: true,
      },
    ],
  },
];

/** A deal for this one dukan. An empty box means the number in grey. */
export const dealFields = (t: T, now: Terms, commission: number): FieldGroup[] => [
  { fields: termFields(t, now) },
  {
    title: t("fields.commission_bps"),
    hint: t("shops.commissionHint"),
    fields: [
      {
        kind: "number",
        name: "commission_bps",
        label: t("fields.commission_bps"),
        placeholder: String(commission / 100),
        suffix: "%",
        scale: 100,
        decimals: 2,
        min: 0,
        max: 30,
        half: true,
      },
      {
        kind: "long",
        name: "note",
        label: t("fields.note"),
        hint: t("shops.noteHint"),
        max: 500,
        rows: 3,
      },
    ],
  },
];

export const shelfFields = (t: T, categories: Option[], brands: Option[]): FieldGroup[] => [
  {
    fields: [
      {
        kind: "photo",
        name: "image_path",
        label: t("fields.image_path"),
        hint: t("shelf.photoHint"),
        bucket: "product-images",
        folder: "shelf",
      },
      { kind: "text", name: "name", label: t("fields.name"), max: 160, required: true },
      { kind: "text", name: "name_ur", label: t("fields.name_ur"), max: 160, dir: "rtl" },
      {
        kind: "rupees",
        name: "selling_price_paisa",
        label: t("fields.selling_price_paisa"),
        required: true,
        half: true,
      },
      { kind: "rupees", name: "mrp_paisa", label: t("fields.mrp_paisa"), half: true },
      {
        kind: "number",
        name: "qty_on_hand",
        label: t("fields.qty_on_hand"),
        min: 0,
        max: 1_000_000,
        decimals: 3,
        required: true,
        half: true,
      },
      {
        kind: "text",
        name: "pack_size_label",
        label: t("fields.pack_size_label"),
        max: 40,
        half: true,
      },
      {
        kind: "pick",
        name: "category_id",
        label: t("fields.category_id"),
        options: categories,
        half: true,
      },
      {
        kind: "pick",
        name: "brand_id",
        label: t("fields.brand_id"),
        options: brands,
        none: t("catalog.noBrand"),
        half: true,
      },
      {
        kind: "switch",
        name: "is_visible_online",
        label: t("fields.is_visible_online"),
        hint: t("shelf.visibleHint"),
      },
      {
        kind: "switch",
        name: "is_active",
        label: t("shelf.onShelf"),
        hint: t("shelf.onShelfHint"),
      },
    ],
  },
];
