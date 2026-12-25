import { ChevronRight, FileText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { type ContentSlug, contentSlugs, legalDocs } from "@/features/legal/docs";
import { localeNames } from "@/i18n/locales";
import { Link } from "@/i18n/navigation";
import type { T } from "../shops/fields";
import { Panel } from "../ui/panel";
import { type OwnPage, type PageState, pageState } from "./data";
import { contentLocales } from "./locales";

const tones: Record<PageState, StatusTone> = { live: "success", draft: "warning", app: "neutral" };

export const PageStateTag = ({ t, state }: { t: T; state: PageState }) => (
  <StatusBadge tone={tones[state]}>{t(`content.state.${state}`)}</StatusBadge>
);

export const pageName = async (slug: ContentSlug) => {
  const t = await getTranslations("legal");
  return t(`${legalDocs[slug].name}.title`);
};

/** Terms, privacy and refunds: what people read in each language, and a way in to change it. */
export async function PagesTab({ t, pages }: { t: T; pages: OwnPage[] }) {
  const names = await Promise.all(contentSlugs.map(pageName));
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
      {contentSlugs.map((slug, index) => (
        <Panel key={slug} icon={FileText} colour="ocean" title={names[index]} flush>
          <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
            {contentLocales.map((locale) => (
              <li key={locale}>
                <Link
                  href={`/admin/content/${slug}?lang=${locale}`}
                  className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-5"
                >
                  <span lang={locale} className="min-w-0 flex-1 text-base font-semibold text-ink">
                    {localeNames[locale]}
                  </span>
                  <PageStateTag
                    t={t}
                    state={pageState(
                      pages.find((page) => page.slug === slug && page.locale === locale),
                    )}
                  />
                  <ChevronRight
                    aria-hidden
                    className="size-5 shrink-0 text-muted rtl:-scale-x-100"
                    strokeWidth={1.75}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
