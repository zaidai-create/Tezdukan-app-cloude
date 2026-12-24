import type { Shelves } from "../catalog/data";
import type { Option } from "../core/fields";
import { customerScreens, dukanScreens } from "../core/places";
import type { Promotions } from "./data";
import type { T } from "./fields";

const shown = (row: { is_active: boolean }) => row.is_active;

/** Everywhere a banner can lead a customer: a screen, a category, a dukan or a brand. */
export const customerPlaces = (t: T, shelves: Shelves, { dukans }: Promotions): Option[] => [
  ...customerScreens(t),
  ...shelves.categories.filter(shown).map((row) => ({
    value: `/categories?c=${row.id}`,
    label: row.name,
    hint: t("fields.category_id"),
  })),
  ...dukans.map((row) => ({
    value: `/shops/${row.slug}`,
    label: row.name,
    hint: t("list.dukan"),
  })),
  ...shelves.brands.filter(shown).map((row) => ({
    value: `/categories?brand=${row.id}`,
    label: row.name,
    hint: t("fields.brand_id"),
  })),
];

/** The same for a dukandar: wholesale categories and distributors. */
export const dukanPlaces = (t: T, shelves: Shelves, { orgs }: Promotions): Option[] => [
  ...dukanScreens(t),
  ...shelves.categories.filter(shown).map((row) => ({
    value: `/dukan/categories/${row.slug}`,
    label: row.name,
    hint: t("fields.category_id"),
  })),
  ...orgs.map((row) => ({
    value: `/dukan/distributors/${row.id}`,
    label: row.name,
    hint: t("list.distributor"),
  })),
];
