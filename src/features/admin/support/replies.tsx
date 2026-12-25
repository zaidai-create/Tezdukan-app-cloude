import { MessageSquareQuote, Pencil, Plus } from "lucide-react";
import { getLocale } from "next-intl/server";
import { wordsFor } from "@/features/help/words";
import { RecentChanges } from "../activity/list";
import type { T } from "../shops/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { MoveRow } from "../ui/move-row";
import { getHelpDesk, topicName } from "./data";
import { replyFields } from "./fields";

const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,1fr)_200px_88px_56px_44px]";

/** Answers the team sends again and again, ready in the three languages. */
export async function RepliesTab({ t }: { t: T }) {
  const [locale, { topics, replies }] = await Promise.all([getLocale(), getHelpDesk()]);
  const options = topics.map((topic) => ({ value: topic.id, label: topicName(topic, locale) }));
  const add = (
    <EditSheet
      entity="reply"
      id={null}
      title={t("support.newReply")}
      groups={replyFields(t, options)}
      fixed={{ sort_order: replies.length + 1 }}
      variant="primary"
    >
      <Plus aria-hidden strokeWidth={1.75} />
      {t("support.newReply")}
    </EditSheet>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl px-1 text-base text-pretty text-muted">
          {t("support.repliesHint")}
        </p>
        {add}
      </div>
      {replies.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere icon={MessageSquareQuote} title={t("support.noReplies")} />
        </div>
      ) : (
        <ListPanel
          label={t("support.tabs.replies")}
          columns={columns}
          titles={[
            { label: t("support.answer") },
            { label: t("support.topic") },
            { label: t("catalog.order") },
            { label: t("support.used"), end: true },
            { label: "" },
          ]}
        >
          {replies.map((reply) => {
            const topic = topics.find((item) => item.id === reply.topic_id);
            const about = topic ? topicName(topic, locale) : t("support.anyTopic");
            const edit = (className: string) => (
              <EditSheet
                entity="reply"
                id={reply.id}
                title={reply.title}
                groups={replyFields(t, options)}
                values={reply}
                variant="ghost"
                size="icon"
                className={className}
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.edit", { name: reply.title })}</span>
              </EditSheet>
            );
            return (
              <PlainRow key={reply.id} columns={columns}>
                <span className="min-w-0">
                  <span
                    dir="auto"
                    className="block match-parent text-base font-semibold text-pretty text-ink"
                  >
                    {reply.title}
                  </span>
                  <span dir="auto" className="line-clamp-2 match-parent text-base text-muted">
                    {wordsFor(locale, {
                      en: reply.body,
                      ur: reply.body_ur,
                      roman: reply.body_roman,
                    })}
                  </span>
                  <span className="block text-sm text-muted lg:hidden">{about}</span>
                </span>
                <span className="hidden truncate text-base text-ink lg:block">{about}</span>
                <span className="hidden lg:block">
                  <MoveRow entity="reply" rows={replies} id={reply.id} name={reply.title} />
                </span>
                <span className="flex items-center justify-end gap-1 self-start lg:self-center">
                  {edit("lg:hidden")}
                  <LiveSwitch
                    label={t("catalog.showLabel", { name: reply.title })}
                    checked={reply.is_active}
                    kind="entity"
                    target={{ entity: "reply", id: reply.id }}
                    field="is_active"
                  />
                </span>
                {edit("hidden lg:inline-flex")}
              </PlainRow>
            );
          })}
        </ListPanel>
      )}
      <RecentChanges desk="support" />
    </>
  );
}
