import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { localeNames } from "@/i18n/locales";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { oneOf, type SearchParams } from "../core/params";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Segments } from "../ui/segments";
import { builtInPage, getContent, isContentSlug, pageState } from "./data";
import { contentLocales } from "./locales";
import { PageEditor } from "./page-editor";
import { pageName, PageStateTag } from "./pages-tab";

type PageParams = Promise<{ slug: string }>;

/** One legal page, one language at a time. */
export function ContentEditorPage(props: { params: PageParams; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Editor {...props} />
    </Suspense>
  );
}

async function Editor({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  const { slug } = await params;
  if (!isContentSlug(slug)) notFound();
  const access = await getAdminAccess(`/admin/content/${slug}`);
  if (!hasDesk(access, "control")) return <NotYourDesk />;
  const locale = oneOf(contentLocales, (await searchParams).lang);
  const [t, name, content, builtIn] = await Promise.all([
    getTranslations("admin"),
    pageName(slug),
    getContent(),
    builtInPage(slug, locale),
  ]);
  const page = content.pages.find((row) => row.slug === slug && row.locale === locale);

  return (
    <AdminPage
      back={{ href: "/admin/content", label: t("content.title") }}
      title={name}
      hint={t(`content.stateHint.${pageState(page)}`)}
      tags={<PageStateTag t={t} state={pageState(page)} />}
      actions={
        <Button asChild variant="secondary">
          <a href={`/${slug}`} target="_blank" rel="noopener">
            <ExternalLink aria-hidden strokeWidth={1.75} />
            {t("content.open")}
          </a>
        </Button>
      }
    >
      <Segments
        label={t("fields.locale")}
        items={contentLocales.map((item) => ({
          href: `/admin/content/${slug}?lang=${item}`,
          label: localeNames[item],
          active: item === locale,
        }))}
      />
      <PageEditor
        // Another language, or another version of this one, is another form.
        key={`${locale}:${page?.id ?? "new"}:${page?.version ?? 0}`}
        slug={slug}
        locale={locale}
        page={
          page
            ? {
                id: page.id,
                title: page.title,
                body: page.body_md,
                published: page.is_published,
              }
            : null
        }
        builtIn={builtIn}
      />
      {page ? <RecentChanges entityId={page.id} /> : null}
    </AdminPage>
  );
}
