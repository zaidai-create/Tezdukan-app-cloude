import type { FieldGroup, Option } from "../core/fields";
import { type T, themeOptions } from "../shops/fields";

/** Who the distributor is and where the warehouse stands. The same boxes add a new one. */
export const orgFields = (t: T, areas: Option[]): FieldGroup[] => [
  {
    fields: [
      {
        kind: "photo",
        name: "logo_path",
        label: t("fields.logo_path"),
        bucket: "shop-media",
        folder: "platform",
      },
      { kind: "text", name: "name", label: t("fields.name"), max: 120, required: true },
      {
        kind: "phone",
        name: "phone",
        label: t("fields.phone"),
        hint: t("orgs.phoneHint"),
        required: true,
        half: true,
      },
      { kind: "text", name: "email", label: t("fields.email"), dir: "ltr", max: 120, half: true },
    ],
  },
  {
    title: t("shops.place"),
    fields: [
      { kind: "pick", name: "area_id", label: t("fields.area_id"), options: areas, required: true },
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
      { kind: "text", name: "legal_name", label: t("fields.legal_name"), max: 160 },
      { kind: "text", name: "ntn", label: t("fields.ntn"), dir: "ltr", max: 40, half: true },
      { kind: "text", name: "strn", label: t("fields.strn"), dir: "ltr", max: 40, half: true },
    ],
  },
];

export const orgLookFields = (t: T): FieldGroup[] => [
  {
    fields: [
      {
        kind: "long",
        name: "description",
        label: t("fields.description"),
        hint: t("orgs.aboutHint"),
        max: 500,
        rows: 3,
      },
      { kind: "choice", name: "theme", label: t("fields.theme"), options: themeOptions(t) },
    ],
  },
];

/** What a stock order costs to deliver, and which areas it reaches. */
export const orgTermFields = (t: T, areas: Option[]): FieldGroup[] => [
  {
    fields: [
      {
        kind: "rupees",
        name: "min_order_paisa",
        label: t("fields.min_order_paisa"),
        required: true,
        half: true,
      },
      {
        kind: "rupees",
        name: "delivery_fee_paisa",
        label: t("fields.delivery_fee_paisa"),
        required: true,
        half: true,
      },
      {
        kind: "rupees",
        name: "free_delivery_above_paisa",
        label: t("fields.free_delivery_above_paisa"),
        hint: t("orgs.freeAboveHint"),
        half: true,
      },
      {
        kind: "many",
        name: "served_area_ids",
        label: t("fields.served_area_ids"),
        hint: t("orgs.areasHint"),
        options: areas,
        all: t("orgs.everywhere"),
      },
    ],
  },
];

export const orgShelfFields = (t: T, categories: Option[], brands: Option[]): FieldGroup[] => [
  {
    fields: [
      {
        kind: "photo",
        name: "image_path",
        label: t("fields.image_path"),
        hint: t("orgs.productPhotoHint"),
        bucket: "product-images",
        folder: "shelf",
      },
      { kind: "text", name: "name", label: t("fields.name"), max: 160, required: true },
      { kind: "text", name: "name_ur", label: t("fields.name_ur"), max: 160, dir: "rtl" },
      {
        kind: "rupees",
        name: "trade_price_paisa",
        label: t("fields.trade_price_paisa"),
        hint: t("orgs.tradeHint"),
        required: true,
        half: true,
      },
      { kind: "rupees", name: "mrp_paisa", label: t("fields.mrp_paisa"), half: true },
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
      { kind: "long", name: "description", label: t("fields.description"), max: 500, rows: 3 },
      {
        kind: "switch",
        name: "is_active",
        label: t("orgs.sells"),
        hint: t("orgs.sellsHint"),
      },
    ],
  },
];
