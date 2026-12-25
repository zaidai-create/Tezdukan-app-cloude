import { Type } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { localeNames } from "@/i18n/locales";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager, PlainRow } from "../ui/list";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import type { OwnText } from "./data";
import { type WordPart, wordPartIds } from "./parts";
import { WordSheet } from "./word-sheet";
import { findWords, WORDS_PER_PAGE } from "./words";

const path = "/admin/content";
const views = ["all", "changed"] as const;
const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.7fr)_44px]";

/** Every text of the app, to find by the words on the screen and to rewrite. */
export async function WordsTab({ t, params, own }: { t: T; params: Params; own: OwnText[] }) {
  const query = first(params.q)?.trim() || undefined;
  const view = oneOf(views, params.view);
  const wanted = first(params.part);
  const part = wordPartIds.find((id) => id === wanted) ?? null;
  const page = pageOf(params.page);
  const { total, rows } = await findWords({ query, changed: view === "changed", part }, own, page);
  const partName = (id: WordPart) => t(`content.parts.${id}`);

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchField label={t("content.search")} placeholder={t("content.searchHint")} />
        <div className="flex flex-wrap items-center gap-2">
          <Segments
            label={t("catalog.viewsLabel")}
            items={views.map((item) => ({
              href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
              label: t(`content.views.${item}`),
              active: item === view,
              count: item === "changed" ? new Set(own.map((row) => row.key)).size : undefined,
            }))}
          />
          <FilterPick
            param="part"
            label={t("content.part")}
            options={wordPartIds.map((id) => ({ value: id, label: partName(id) }))}
          />
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Type}
            title={view === "changed" && !query ? t("content.noneChanged") : t("content.noWords")}
            hint={
              view === "changed" && !query ? t("content.noneChangedHint") : t("content.noWordsHint")
            }
          />
        </div>
      ) : (
        <ListPanel
          label={t("content.tabs.words")}
          columns={columns}
          titles={[
            { label: localeNames.en },
            { label: localeNames.ur },
            { label: localeNames["ur-Latn"] },
            { label: t("content.part") },
            { label: "" },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={WORDS_PER_PAGE} total={total} />
          }
        >
          {rows.map((word) => {
            const changed = Object.values(word.texts).some((text) => text.own !== null);
            return (
              <PlainRow key={word.key} columns={columns}>
                <div className="min-w-0">
                  <p
                    dir="auto"
                    lang="en"
                    className="line-clamp-2 match-parent text-base font-semibold text-ink"
                  >
                    {word.texts.en.reads}
                  </p>
                  <p
                    dir="auto"
                    lang="ur"
                    className="line-clamp-1 match-parent text-sm text-muted lg:hidden"
                  >
                    {word.texts.ur.reads}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted lg:hidden">
                    <span>{partName(word.part)}</span>
                    {changed ? <ChangedTag t={t} /> : null}
                  </p>
                </div>
                <div className="hidden min-w-0 lg:block">
                  <p dir="auto" lang="ur" className="line-clamp-2 match-parent text-base text-ink">
                    {word.texts.ur.reads}
                  </p>
                </div>
                <div className="hidden min-w-0 lg:block">
                  <p dir="auto" className="line-clamp-2 match-parent text-base text-ink">
                    {word.texts["ur-Latn"].reads}
                  </p>
                </div>
                <p className="hidden text-sm text-muted lg:block">
                  <span className="block">{partName(word.part)}</span>
                  {changed ? <ChangedTag t={t} /> : null}
                </p>
                <WordSheet word={word} />
              </PlainRow>
            );
          })}
        </ListPanel>
      )}
    </>
  );
}

const ChangedTag = ({ t }: { t: T }) => (
  <StatusBadge tone="success">{t("content.changed")}</StatusBadge>
);
