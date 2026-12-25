import type { getTranslations } from "next-intl/server";
import type { FieldGroup, Option } from "../core/fields";

export type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

const units = ["g", "kg", "ml", "l", "pc"] as const;
/** The colours a category tile can have when it has no photo, as the app knows them. */
const tints = ["mint", "awning", "peach", "teal", "sand", "sky"] as const;

export function productFields(t: T, categories: Option[], brands: Option[]): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "photo",
          name: "image_path",
          label: t("fields.image_path"),
          hint: t("catalog.photoHint"),
          bucket: "product-images",
          folder: "master",
        },
        { kind: "text", name: "name", label: t("fields.name"), max: 160, required: true },
        { kind: "text", name: "name_ur", label: t("fields.name_ur"), max: 160, dir: "rtl" },
        {
          kind: "pick",
          name: "category_id",
          label: t("fields.category_id"),
          options: categories,
          required: true,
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
          kind: "text",
          name: "pack_size_label",
          label: t("fields.pack_size_label"),
          placeholder: "950 g",
          max: 40,
          half: true,
        },
        { kind: "rupees", name: "mrp_paisa", label: t("fields.mrp_paisa"), half: true },
      ],
    },
    {
      title: t("catalog.more"),
      hint: t("catalog.moreHint"),
      fields: [
        {
          kind: "text",
          name: "barcode",
          label: t("fields.barcode"),
          dir: "ltr",
          max: 14,
          half: true,
        },
        { kind: "text", name: "sku", label: t("fields.sku"), dir: "ltr", max: 40, half: true },
        {
          kind: "number",
          name: "net_quantity",
          label: t("fields.net_quantity"),
          decimals: 3,
          min: 0,
          half: true,
        },
        {
          kind: "choice",
          name: "net_unit",
          label: t("fields.net_unit"),
          options: units.map((unit) => ({ value: unit, label: t(`options.net_unit.${unit}`) })),
          none: t("form.choose"),
          half: true,
        },
        {
          kind: "number",
          name: "units_per_carton",
          label: t("fields.units_per_carton"),
          min: 1,
          max: 10_000,
          half: true,
        },
        { kind: "long", name: "description", label: t("fields.description"), max: 1000, rows: 3 },
        {
          kind: "switch",
          name: "is_active",
          label: t("catalog.active"),
          hint: t("catalog.activeHint"),
        },
      ],
    },
  ];
}

export function brandFields(t: T): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "photo",
          name: "logo_path",
          label: t("fields.logo_path"),
          bucket: "product-images",
          folder: "brands",
        },
        { kind: "text", name: "name", label: t("fields.name"), max: 80, required: true },
        { kind: "text", name: "name_ur", label: t("fields.name_ur"), max: 80, dir: "rtl" },
        { kind: "text", name: "manufacturer", label: t("fields.manufacturer"), max: 120 },
        {
          kind: "switch",
          name: "is_active",
          label: t("catalog.shown"),
          hint: t("catalog.brandOffHint"),
        },
      ],
    },
  ];
}

/** `parents`: the main categories this one may sit in (not itself, not a sub-category). */
export function categoryFields(t: T, parents: Option[]): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "photo",
          name: "image_path",
          label: t("fields.image_path"),
          bucket: "product-images",
          folder: "categories",
        },
        { kind: "text", name: "name", label: t("fields.name"), max: 80, required: true },
        { kind: "text", name: "name_ur", label: t("fields.name_ur"), max: 80, dir: "rtl" },
        {
          kind: "pick",
          name: "parent_id",
          label: t("fields.parent_id"),
          hint: t("catalog.parentHint"),
          options: parents,
          none: t("catalog.mainCategory"),
        },
        {
          kind: "choice",
          name: "tint",
          label: t("fields.tint"),
          hint: t("catalog.tintHint"),
          options: tints.map((tint) => ({ value: tint, label: t(`options.tint.${tint}`) })),
          none: t("catalog.anyColour"),
        },
        {
          kind: "switch",
          name: "is_active",
          label: t("catalog.shown"),
          hint: t("catalog.categoryOffHint"),
        },
      ],
    },
  ];
}
