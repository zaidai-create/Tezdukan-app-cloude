import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { getAdminAccess, hasDesk } from "../access";
import { oneOf, type SearchParams } from "../core/params";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { getContent } from "./data";
import { PagesTab } from "./pages-tab";
import { WordsTab } from "./words-tab";

const tabs = ["pages", "words"] as const;
const path = "/admin/content";

/** What the app says: its legal pages and every word on its screens. */
export function ContentPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "control")) return <NotYourDesk />;
  const [t, params, content] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    getContent(),
  ]);
  const tab = oneOf(tabs, params.tab);
  return (
    <AdminPage title={t("content.title")} hint={t(`content.hints.${tab}`)}>
      <Segments
        label={t("content.title")}
        items={tabs.map((item) => ({
          href: item === "pages" ? path : `${path}?tab=${item}`,
          label: t(`content.tabs.${item}`),
          active: item === tab,
        }))}
      />
      {tab === "pages" ? (
        <PagesTab t={t} pages={content.pages} />
      ) : (
        <WordsTab t={t} params={params} own={content.texts} />
      )}
    </AdminPage>
  );
}
