import type { getTranslations } from "next-intl/server";
import type { FieldGroup, Option } from "../core/fields";
import { shopTiers } from "../shops/fields";
import type { BannerPlace } from "./data";

export type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

export function bannerFields(
  t: T,
  {
    place,
    areas,
    places,
    isNew,
  }: { place: BannerPlace; areas: Option[]; places: Option[]; isNew: boolean },
): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "photo",
          name: "image_path",
          label: t("fields.image_path"),
          hint: t("promotions.photoHint"),
          bucket: "product-images",
          folder: "banners",
          shape: "square",
          required: true,
        },
        {
          kind: "text",
          name: "title",
          label: t("fields.title"),
          hint: t("promotions.titleHint"),
          max: 60,
          required: true,
        },
        {
          kind: "text",
          name: "title_ur",
          label: t("fields.title_ur"),
          hint: t("promotions.titleUrHint"),
          max: 60,
          dir: "rtl",
        },
        {
          kind: "text",
          name: "subtitle",
          label: t("fields.subtitle"),
          hint: t("promotions.subtitleHint"),
          max: 80,
        },
        {
          kind: "link",
          name: "link",
          label: t("fields.link"),
          places,
          none: place === "dukan_home" ? t("places.dukanHome") : t("places.categories"),
        },
      ],
    },
    {
      title: t("promotions.who"),
      fields: [
        {
          kind: "many",
          name: "area_ids",
          label: t("fields.area_ids"),
          options: areas,
          all: t("promotions.everywhere"),
        },
        ...(place === "dukan_home"
          ? [
              {
                kind: "many" as const,
                name: "segments",
                label: t("fields.tier"),
                options: shopTiers.map((tier) => ({
                  value: tier,
                  label: t(`options.tier.${tier}`),
                })),
                all: t("promotions.everyTier"),
              },
            ]
          : []),
      ],
    },
    { title: t("promotions.when"), fields: momentFields(t, isNew) },
  ];
}

const momentFields = (t: T, isNew: boolean): FieldGroup["fields"] => [
  {
    kind: "moment",
    name: "starts_at",
    label: t("fields.starts_at"),
    // A new one starts at once; the time an old one started is never empty.
    hint: isNew ? t("promotions.startsHint") : undefined,
    required: !isNew,
    half: true,
  },
  {
    kind: "moment",
    name: "ends_at",
    label: t("fields.ends_at"),
    hint: t("promotions.endsHint"),
    half: true,
  },
];

export function couponFields(
  t: T,
  { dukans, areas, isNew }: { dukans: Option[]; areas: Option[]; isNew: boolean },
): FieldGroup[] {
  return [
    {
      title: t("promotions.gives"),
      fields: [
        {
          kind: "choice",
          name: "kind",
          label: t("fields.kind"),
          options: (["percent", "amount", "free_delivery"] as const).map((kind) => ({
            value: kind,
            label: t(`options.kind.${kind}`),
          })),
        },
        {
          kind: "number",
          name: "percent",
          label: t("fields.percent"),
          suffix: "%",
          min: 1,
          max: 100,
          required: true,
          half: true,
          when: { field: "kind", is: ["percent"] },
        },
        {
          kind: "rupees",
          name: "max_discount_paisa",
          label: t("fields.max_discount_paisa"),
          placeholder: t("promotions.noLimit"),
          half: true,
          when: { field: "kind", is: ["percent"] },
        },
        {
          kind: "rupees",
          name: "amount_paisa",
          label: t("fields.amount_paisa"),
          required: true,
          half: true,
          when: { field: "kind", is: ["amount"] },
        },
      ],
    },
    {
      title: t("promotions.reads"),
      fields: [
        {
          kind: "text",
          name: "code",
          label: t("fields.code"),
          hint: t("promotions.codeHint"),
          placeholder: "TEZ100",
          code: true,
          dir: "ltr",
          max: 20,
          required: true,
        },
        {
          kind: "text",
          name: "title",
          label: t("fields.title"),
          hint: t("promotions.couponTitleHint"),
          max: 80,
          required: true,
        },
        {
          kind: "text",
          name: "title_ur",
          label: t("fields.title_ur"),
          hint: t("promotions.titleUrHint"),
          max: 80,
          dir: "rtl",
        },
      ],
    },
    {
      title: t("promotions.rules"),
      fields: [
        {
          kind: "rupees",
          name: "min_order_paisa",
          label: t("fields.min_order_paisa"),
          placeholder: "0",
          blank: 0,
        },
        {
          kind: "number",
          name: "per_person_limit",
          label: t("fields.per_person_limit"),
          min: 1,
          max: 1000,
          required: true,
          half: true,
        },
        {
          kind: "number",
          name: "total_limit",
          label: t("fields.total_limit"),
          placeholder: t("promotions.noLimit"),
          min: 1,
          max: 1_000_000,
          half: true,
        },
        {
          kind: "switch",
          name: "first_order_only",
          label: t("fields.first_order_only"),
          hint: t("promotions.firstHint"),
        },
      ],
    },
    {
      title: t("promotions.where"),
      fields: [
        {
          kind: "many",
          name: "shop_ids",
          label: t("fields.shop_ids"),
          options: dukans,
          all: t("promotions.everyDukan"),
        },
        {
          kind: "many",
          name: "area_ids",
          label: t("fields.area_ids"),
          options: areas,
          all: t("promotions.everywhere"),
        },
        {
          kind: "choice",
          name: "paid_by",
          label: t("fields.paid_by"),
          hint: t("promotions.paidHint"),
          options: (["platform", "dukan"] as const).map((who) => ({
            value: who,
            label: t(`options.paid_by.${who}`),
          })),
        },
      ],
    },
    {
      title: t("promotions.when"),
      fields: [
        ...momentFields(t, isNew),
        {
          kind: "switch",
          name: "is_listed",
          label: t("fields.is_listed"),
          hint: t("promotions.listedHint"),
        },
      ],
    },
  ];
}

export const schemeFields = (t: T): FieldGroup[] => [
  {
    fields: [
      {
        kind: "moment",
        name: "ends_at",
        label: t("fields.ends_at"),
        hint: t("promotions.schemeEndsHint"),
      },
    ],
  },
];
