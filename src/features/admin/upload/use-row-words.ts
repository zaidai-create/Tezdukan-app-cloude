"use client";

import { useTranslations } from "next-intl";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { formatPkMobile } from "@/lib/phone";
import { fieldsOf, type RowProblem, type UploadKind } from "./columns";
import type { Answer } from "./schemas";

/** Names that are kept as another field's word in the panel. */
const same: Record<string, string> = {
  brand: "brand_id",
  category: "category_id",
  area: "area_id",
  note: "lead_note",
};

/** What a row does or why it cannot go in, in words. */
export function useRowWords(kind: UploadKind) {
  const t = useTranslations("admin");

  const label = (field: string): string => {
    if (field === "is_active") return t("upload.shown");
    const key = `fields.${same[field] ?? field}` as "fields.name";
    return t.has(key) ? t(key) : field;
  };

  const value = (field: string, raw: unknown): string => {
    if (raw === null || raw === undefined || raw === "") return t("describe.empty");
    if (typeof raw === "boolean") return raw ? t("files.yes") : t("files.no");
    if (typeof raw === "number")
      return field.endsWith("_paisa") ? formatRs(raw) : formatNumber(raw);
    if (Array.isArray(raw)) return raw.length === 0 ? t("describe.none") : raw.join(", ");
    const text = String(raw);
    if (field === "phone" || field === "whatsapp") return formatPkMobile(text);
    const option = `options.${field}.${text}` as "options.kind.dukan";
    return /^[a-z_]+$/.test(text) && t.has(option) ? t(option) : text;
  };

  /** What is new about it, or what changes from what to what. */
  const news = ({ state, before, after, made }: Answer): string => {
    const entries = Object.entries(after ?? {}).filter(([field]) => field !== "assigned_to");
    const lines =
      state === "new"
        ? entries
            .filter(([field, raw]) => !["name", "name_ur"].includes(field) && raw !== null)
            .map(([field, raw]) => (typeof raw === "boolean" ? null : value(field, raw)))
        : entries.map(([field, raw]) =>
            t("upload.fromTo", {
              field: label(field),
              from: value(field, before?.[field]),
              to: value(field, raw),
            }),
          );
    if (made) lines.push(t("upload.newBrand", { name: made }));
    return lines.filter((line) => line !== null).join(" · ");
  };

  /** Words of the database for a row it refused. `asked` is what the file says. */
  const refusal = (
    { error, detail }: Answer,
    asked: Record<string, string | undefined>,
  ): string => {
    if (error === "no_such_category") {
      return t("upload.wrong.category", { name: asked.category ?? "" });
    }
    if (error === "no_such_brand") return t("upload.wrong.brand", { name: asked.brand ?? "" });
    if (error === "no_such_area") return t("upload.wrong.area", { name: asked.area ?? "" });
    if (error === "which_pack") return t("upload.wrong.which");
    if (error === "on_tezdukan") return t("upload.wrong.here");
    if (error === "already_exists") return t(`upload.${kind}.taken`);
    if (detail === "category_id") return t("upload.wrong.needsCategory");
    // The database names a column, or a rule that has the column in its name.
    const field = fieldsOf(kind)
      .map((item) => item.id)
      .toSorted((a, b) => b.length - a.length)
      .find((id) => detail === id || detail?.includes(`_${id}_`));
    return field ? t("upload.wrong.field", { field: label(field) }) : t("errors.generic");
  };

  const problem = (row: RowProblem): string =>
    row.why === "value"
      ? t("upload.wrong.value", { field: label(row.field), value: row.value })
      : row.why === "twice"
        ? t("upload.wrong.twice", { row: row.first })
        : t("upload.wrong.name");

  return { t, label, news, refusal, problem };
}
