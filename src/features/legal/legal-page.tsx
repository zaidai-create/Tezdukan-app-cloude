import { ArrowLeft } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Markdown } from "@/components/markdown";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import { getContentPage } from "./data";
import { type ContentSlug, legalDocs } from "./docs";

/**
 * Terms, privacy and refund policy: short, plain-language pages linked from Account. A page the
 * team has written in the control panel takes the place of the one that came with the app.
 */
export async function LegalPage({ doc }: { doc: ContentSlug }) {
  const [t, locale] = await Promise.all([getTranslations("legal"), getLocale()]);
  const page = await getContentPage(doc, locale);
  const { name, sections } = legalDocs[doc];
  return (
    <main className="min-h-dvh bg-canvas">
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-5 pb-12">
        <header className="flex items-center gap-3">
          <Link
            href="/account"
            aria-label={t("back")}
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card"
          >
            <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
          </Link>
          <div>
            <h1 className="font-heading text-2xl font-bold text-ink" dir="auto">
              {page?.title ?? t(`${name}.title`)}
            </h1>
            <p className="text-sm text-muted">
              {page ? t("updatedOn", { date: formatDate(page.updatedAt) }) : t("updated")}
            </p>
          </div>
        </header>
        {page ? (
          <div className="rounded-lg border border-border/60 bg-surface p-4 shadow-card">
            <Markdown source={page.body} />
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border/70 rounded-lg border border-border/60 bg-surface shadow-card">
            {sections.map((section) => (
              <section key={section} className="flex flex-col gap-1 p-4">
                <h2 className="font-heading text-lg font-semibold text-ink">
                  {t(`${name}.${section}.title` as "terms.s1.title")}
                </h2>
                <p className="text-base text-ink/80">
                  {t(`${name}.${section}.body` as "terms.s1.body")}
                </p>
              </section>
            ))}
          </div>
        )}
      </article>
    </main>
  );
}
