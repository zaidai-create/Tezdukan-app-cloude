import { CircleHelp, ExternalLink, Pencil, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { getLocale } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { topicIcon } from "@/features/help/topics";
import { wordsFor } from "@/features/help/words";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/locales";
import { fit } from "@/lib/match";
import { type AdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { first, hrefWith, idOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { MoveRow } from "../ui/move-row";
import { Note } from "../ui/note";
import { Panel } from "../ui/panel";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { getHelpDesk, type HelpQuestion, topicName } from "./data";
import { questionFields, topicFields } from "./fields";

const path = "/admin/support";
const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1fr)_170px_96px_88px_56px_44px]";
/** A panel around rows that already bring their own glass. */
const bare =
  "[&>div]:rounded-none [&>div]:border-0 [&>div]:border-t [&>div]:border-glass-line [&>div]:bg-transparent [&>div]:shadow-none";

/** The help centre of the app: the same rows people read there, and Tez answers from. */
export async function QuestionsTab({
  t,
  params,
  access,
}: {
  t: T;
  params: Params;
  access: AdminAccess;
}) {
  const locale = await getLocale();
  const { topics, questions } = await getHelpDesk();
  const may = hasDesk(access, "control");
  const query = first(params.q)?.trim() ?? "";
  const picked = idOf(params.topic);
  const fits = (item: HelpQuestion) =>
    fit(
      query,
      item.question,
      [item.question_ur, item.question_roman, item.answer, item.answer_ur, item.answer_roman].join(
        " ",
      ),
    ) > 0;
  const shown = topics
    .filter((topic) => picked === null || topic.id === picked)
    .map((topic) => ({
      topic,
      all: questions.filter((item) => item.topic_id === topic.id),
      rows: questions.filter((item) => item.topic_id === topic.id && fits(item)),
    }))
    .filter(({ rows }) => query === "" || rows.length > 0);
  const options = topics.map((topic) => ({ value: topic.id, label: topicName(topic, locale) }));
  const fresh = { audiences: ["customers"], topic_id: picked ?? topics[0]?.id };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("support.searchHelp")}
          placeholder={t("support.searchHelp")}
          className="min-w-60 flex-1"
        />
        <Button asChild variant="secondary" size="sm" className="h-12">
          <Link href="/help" target="_blank">
            <ExternalLink aria-hidden strokeWidth={1.75} />
            {t("support.seeInApp")}
          </Link>
        </Button>
        {may ? (
          <>
            <EditSheet
              entity="topic"
              id={null}
              title={t("support.newTopic")}
              groups={topicFields(t)}
              values={{ icon: "help" }}
              fixed={{ sort_order: topics.length + 1 }}
              className="h-12"
            >
              <Plus aria-hidden strokeWidth={1.75} />
              {t("support.newTopic")}
            </EditSheet>
            {topics.length > 0 ? (
              <EditSheet
                entity="question"
                id={null}
                title={t("support.newQuestion")}
                hint={t("support.newQuestionHint")}
                groups={questionFields(t, options)}
                values={fresh}
                fixed={{ sort_order: questions.length + 1 }}
                variant="primary"
                className="h-12"
              >
                <Plus aria-hidden strokeWidth={1.75} />
                {t("support.newQuestion")}
              </EditSheet>
            ) : null}
          </>
        ) : null}
      </div>
      <Segments
        label={t("support.topic")}
        items={[
          {
            href: hrefWith(path, params, { topic: null }),
            label: t("support.allTopics"),
            active: picked === null,
            count: questions.length,
          },
          ...topics.map((topic) => ({
            href: hrefWith(path, params, { topic: topic.id }),
            label: topicName(topic, locale),
            active: topic.id === picked,
            count: topic.questions,
          })),
        ]}
      />
      {may ? null : <Note icon={CircleHelp} title={t("support.readOnly")} />}
      {shown.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere icon={CircleHelp} title={t("support.noQuestion")} />
        </div>
      ) : null}
      {shown.map(({ topic, all, rows }) => {
        const name = topicName(topic, locale);
        return (
          <Panel
            key={topic.id}
            icon={topicIcon(topic.icon)}
            colour={topic.is_active ? "teal" : "amber"}
            title={name}
            hint={
              topic.is_active
                ? t("support.questionCount", { count: all.length })
                : t("support.topicHidden")
            }
            flush
            action={
              may ? (
                <span className="flex items-center gap-1">
                  <span className="max-sm:hidden">
                    <MoveRow entity="topic" rows={topics} id={topic.id} name={name} />
                  </span>
                  <EditSheet
                    entity="topic"
                    id={topic.id}
                    title={name}
                    groups={topicFields(t)}
                    values={topic}
                    variant="ghost"
                    size="icon"
                  >
                    <Pencil aria-hidden strokeWidth={1.75} />
                    <span className="sr-only">{t("catalog.edit", { name })}</span>
                  </EditSheet>
                  <LiveSwitch
                    label={t("catalog.showLabel", { name })}
                    checked={topic.is_active}
                    kind="entity"
                    target={{ entity: "topic", id: topic.id }}
                    field="is_active"
                  />
                </span>
              ) : null
            }
          >
            {rows.length === 0 ? (
              <p className="px-4 pb-5 text-base text-muted lg:px-5">{t("support.emptyTopic")}</p>
            ) : (
              <div className={bare}>
                <ListPanel
                  label={name}
                  columns={columns}
                  titles={[
                    { label: t("support.question") },
                    { label: t("support.forWhom") },
                    { label: t("support.helpful") },
                    { label: t("catalog.order") },
                    { label: t("catalog.shown"), end: true },
                    { label: "" },
                  ]}
                >
                  {rows.map((item) => (
                    <Question
                      key={item.id}
                      t={t}
                      locale={locale}
                      item={item}
                      siblings={all}
                      topics={options}
                      may={may}
                    />
                  ))}
                </ListPanel>
              </div>
            )}
          </Panel>
        );
      })}
      <RecentChanges desk="control" />
    </>
  );
}

function Question({
  t,
  locale,
  item,
  siblings,
  topics,
  may,
}: {
  t: T;
  locale: Locale;
  item: HelpQuestion;
  siblings: HelpQuestion[];
  topics: { value: string; label: string }[];
  may: boolean;
}) {
  const question = wordsFor(locale, {
    en: item.question,
    ur: item.question_ur,
    roman: item.question_roman,
  });
  const answer = wordsFor(locale, {
    en: item.answer,
    ur: item.answer_ur,
    roman: item.answer_roman,
  });
  const missing =
    !item.question_ur || !item.answer_ur || !item.question_roman || !item.answer_roman;
  const whom =
    item.audiences.length === 3
      ? t("options.audience.everyone")
      : item.audiences.map((audience) => t(`options.audience.${audience}`)).join(" · ");
  const votes = (
    <span className="num flex items-center gap-3 text-base text-ink">
      <span className="inline-flex items-center gap-1">
        <ThumbsUp aria-hidden className="size-4 text-primary-strong" strokeWidth={1.75} />
        <span className="sr-only">{t("support.helped")}</span>
        {item.helped}
      </span>
      <span className="inline-flex items-center gap-1">
        <ThumbsDown aria-hidden className="size-4 text-muted" strokeWidth={1.75} />
        <span className="sr-only">{t("support.notHelped")}</span>
        {item.not_helped}
      </span>
    </span>
  );
  const edit = (className: string) =>
    may ? (
      <EditSheet
        entity="question"
        id={item.id}
        title={question}
        groups={questionFields(t, topics)}
        values={item}
        variant="ghost"
        size="icon"
        className={className}
      >
        <Pencil aria-hidden strokeWidth={1.75} />
        <span className="sr-only">{t("catalog.edit", { name: question })}</span>
      </EditSheet>
    ) : null;
  return (
    <PlainRow columns={columns}>
      <span className="min-w-0">
        <span
          dir="auto"
          className="block match-parent text-base font-semibold text-pretty text-ink"
        >
          {question}
        </span>
        <span dir="auto" className="line-clamp-2 match-parent text-base text-muted">
          {answer}
        </span>
        {missing ? (
          <span className="block text-sm text-awning-ink">{t("support.missing")}</span>
        ) : null}
      </span>
      <span className="hidden text-base text-ink lg:block">{whom}</span>
      <span className="hidden lg:block">{votes}</span>
      <span className="hidden lg:block">
        {may ? <MoveRow entity="question" rows={siblings} id={item.id} name={question} /> : null}
      </span>
      <span className="flex items-center justify-end gap-1 self-start lg:self-center">
        {edit("lg:hidden")}
        <LiveSwitch
          label={t("catalog.showLabel", { name: question })}
          checked={item.is_published}
          kind="entity"
          target={{ entity: "question", id: item.id }}
          field="is_published"
          disabled={!may}
        />
      </span>
      {edit("hidden lg:inline-flex")}
      <span className="col-span-full flex flex-wrap items-center justify-between gap-x-4 lg:hidden">
        <span className="text-sm text-muted">{whom}</span>
        <span className="flex items-center gap-2">
          {votes}
          {may ? <MoveRow entity="question" rows={siblings} id={item.id} name={question} /> : null}
        </span>
      </span>
    </PlainRow>
  );
}
