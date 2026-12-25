import type { getTranslations } from "next-intl/server";
import type { Preview } from "../core/describe";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

export type Named = {
  action: string;
  entity?: string | null;
  name?: string | null;
  key?: string | null;
  shop?: string | null;
  org?: string | null;
  after?: Record<string, unknown> | null;
};

/** "Dukan paused: Madina Mart", "Announcement changed": what a line of the log is about. */
export function titleOf(t: T, entry: Named): string {
  const title = entry.action.startsWith("broadcast.") ? entry.after?.title : null;
  const about = entry.name ?? entry.shop ?? entry.org ?? (typeof title === "string" ? title : null);
  if (entry.action === "setting.saved" && entry.key) {
    const path = `control.${entry.key}.title` as "control.ordering.title";
    const what = t.has(path)
      ? t(path)
      : t.has(`log.settings.${entry.key}` as "log.settings.delivery")
        ? t(`log.settings.${entry.key}` as "log.settings.delivery")
        : entry.key;
    return t("log.setting", { what });
  }
  const path = `log.actions.${entry.action.replaceAll(".", "_")}` as "log.actions.shop_approved";
  const what = t.has(path) ? t(path) : entry.action.replaceAll(/[._]/g, " ");
  return about ? t("log.about", { what, name: about }) : what;
}

/** The same for a change that has not happened yet: rehearsed, a message says "sent" already. */
export const plannedTitle = (t: T, plan: { kind: string; preview: Preview | null }): string =>
  titleOf(t, {
    ...plan.preview,
    action: plan.kind === "broadcast" || !plan.preview ? `${plan.kind}.saved` : plan.preview.action,
  });
