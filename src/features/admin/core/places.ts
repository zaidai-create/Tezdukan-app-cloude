import type { getTranslations } from "next-intl/server";
import type { Option } from "./fields";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** Screens of the customer's side of the app that a tap can lead to. */
export const customerScreens = (t: T): Option[] => [
  { value: "/", label: t("places.home") },
  { value: "/categories", label: t("places.categories") },
  { value: "/shops", label: t("places.shops") },
  { value: "/orders", label: t("places.orders") },
  { value: "/cart", label: t("places.cart") },
  { value: "/account/support", label: t("places.support") },
  { value: "/register", label: t("places.registerDukan") },
];

/** Screens of the dukandar's side. */
export const dukanScreens = (t: T): Option[] => [
  { value: "/dukan", label: t("places.dukanHome") },
  { value: "/dukan/categories", label: t("places.wholesale") },
  { value: "/dukan/distributors", label: t("places.distributors") },
  { value: "/dukan/orders", label: t("places.dukanOrders") },
  { value: "/dukan/customer-orders", label: t("places.customerOrders") },
  { value: "/dukan/store", label: t("places.onlineDukan") },
  { value: "/dukan/products", label: t("places.dukanProducts") },
  { value: "/dukan/udhaar", label: t("places.udhaar") },
];

/** Screens of the distributor's side. */
export const orgScreens = (t: T): Option[] => [
  { value: "/distributor", label: t("places.orgHome") },
  { value: "/distributor/orders", label: t("places.orgOrders") },
  { value: "/distributor/catalog", label: t("places.orgProducts") },
];

/** The name of a screen, for the log. Null for an address that is not one of these. */
export const screenName = (t: T, link: string): string | null =>
  [...customerScreens(t), ...dukanScreens(t), ...orgScreens(t)].find(
    (screen) => screen.value === link,
  )?.label ?? null;
