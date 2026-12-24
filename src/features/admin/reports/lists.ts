import type { getTranslations } from "next-intl/server";
import { localName } from "@/features/ordering/labels";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { dayText } from "../core/period";
import type { Report, ReportList } from "./data";
import type { Rank } from "./ranking";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** One list of a report as the league table shows it. */
export function rankingOf(
  t: T,
  locale: string,
  report: Report,
  list: ReportList,
  may: { shops: boolean; catalog: boolean },
): { heads: string[]; ranks: Rank[]; numbered: boolean } {
  const sales = t("kpi.sales");
  const orders = (count: number) => t("list.orders", { count });
  const pieces = (count: number) => t("reports.pieces", { count });
  switch (list) {
    case "dukans":
      return {
        numbered: true,
        heads: [
          t("list.dukan"),
          t("kpi.orders"),
          t("reports.delivered"),
          t("reports.cancelled"),
          sales,
        ],
        ranks: report.dukans.map((dukan) => ({
          key: dukan.id,
          name: dukan.name,
          note: dukan.area ?? undefined,
          href: may.shops ? `/admin/shops/${dukan.id}` : undefined,
          value: dukan.sales_paisa,
          side: [dukan.orders, dukan.delivered, dukan.cancelled].map(formatNumber),
          main: formatRs(dukan.sales_paisa),
          short: orders(dukan.orders),
        })),
      };
    case "areas":
      return {
        numbered: true,
        heads: [t("fields.area_id"), t("kpi.orders"), sales],
        ranks: report.areas.map((area) => ({
          key: area.name ?? "none",
          name: area.name
            ? localName({ name: area.name, name_ur: area.name_ur }, locale)
            : t("reports.noArea"),
          value: area.sales_paisa,
          side: [formatNumber(area.orders)],
          main: formatRs(area.sales_paisa),
          short: orders(area.orders),
        })),
      };
    case "categories":
      return {
        numbered: true,
        heads: [t("fields.category_id"), t("reports.piecesHead"), sales],
        ranks: report.categories.map((category) => ({
          key: category.id ?? "none",
          name: category.name
            ? localName({ name: category.name, name_ur: category.name_ur }, locale)
            : t("reports.noCategory"),
          href: may.catalog && category.id ? `/admin/catalog?category=${category.id}` : undefined,
          value: category.sales_paisa,
          side: [formatNumber(category.qty)],
          main: formatRs(category.sales_paisa),
          short: pieces(category.qty),
        })),
      };
    case "best":
      return {
        numbered: true,
        heads: [
          t("fields.master_product_id"),
          t("reports.piecesHead"),
          t("reports.inDukans"),
          sales,
        ],
        ranks: report.products.map((product) => ({
          key: product.name,
          name: localName(product, locale),
          picture: product.image_path,
          value: product.sales_paisa,
          side: [formatNumber(product.qty), formatNumber(product.dukans)],
          main: formatRs(product.sales_paisa),
          short: pieces(product.qty),
        })),
      };
    case "days":
      return {
        numbered: false,
        heads: [t("reports.unit.day"), t("kpi.orders"), t("reports.stockSales"), sales],
        // The newest day first, like every other list of the panel.
        ranks: report.days.toReversed().map((day) => ({
          key: day.day,
          name: dayText(day.day),
          value: day.sales_paisa,
          side: [formatNumber(day.orders), formatRs(day.b2b_paisa)],
          main: formatRs(day.sales_paisa),
          short: orders(day.orders),
        })),
      };
  }
}
