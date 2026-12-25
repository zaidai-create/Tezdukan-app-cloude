import { MessagesSquare } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getConversation } from "@/features/chat/data";
import { wordsFor } from "@/features/help/words";
import { Link } from "@/i18n/navigation";
import { getAdminAccess, hasDesk } from "../access";
import { idOf } from "../core/params";
import { NothingHere } from "../ui/list";
import { AdminPage, NotYourDesk } from "../ui/page";
import { CasePanel } from "./case-panel";
import { getChatCase, getChatOwner, getHelpDesk, topicName } from "./data";
import { DetailsSheet } from "./details-sheet";
import { FinishChat } from "./finish-chat";
import { StaffThread } from "./staff-thread";
import { Who } from "./who";

type PageParams = Promise<{ id: string }>;
const frame =
  "mx-auto -mb-12 grid w-full max-w-[1320px] grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:px-6 lg:pt-6";

/** One chat with the team's own side of it, and who it is with beside it. */
export function SupportChatPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <SupportChat params={params} />
    </Suspense>
  );
}

async function SupportChat({ params }: { params: PageParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/support/${id}`);
  if (!hasDesk(access, "support")) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const owner = await getChatOwner(id);
  if (!owner) return <NotYourChat />;
  const [detail, chat, desk, locale] = await Promise.all([
    getConversation(id, "staff"),
    getChatCase(id),
    getHelpDesk(),
    getLocale(),
  ]);
  const topics = desk.topics.map((topic) => ({ value: topic.id, label: topicName(topic, locale) }));
  const side = (
    <>
      <CasePanel
        current={chat.case}
        past={chat.past}
        people={chat.people}
        topics={topics}
        stays={access.owner}
      />
      <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
        <Who owner={owner} access={access} />
      </Suspense>
    </>
  );
  return (
    <div className={frame}>
      <StaffThread
        // Finished and opened again: start from what the database says.
        key={`${id}-${detail.conversation.status}`}
        initial={detail}
        topic={chat.case?.topic_id ?? null}
        replies={desk.replies
          .filter((reply) => reply.is_active)
          .map((reply) => ({
            id: reply.id,
            title: reply.title,
            topic_id: reply.topic_id,
            words: { en: reply.body, ur: reply.body_ur, roman: reply.body_roman },
          }))}
        help={desk.questions
          .filter((item) => item.is_published)
          .map((item) => ({
            id: item.id,
            title: wordsFor(locale, {
              en: item.question,
              ur: item.question_ur,
              roman: item.question_roman,
            }),
            topic_id: item.topic_id,
            words: { en: item.answer, ur: item.answer_ur, roman: item.answer_roman },
          }))}
        actions={
          <>
            <DetailsSheet>{side}</DetailsSheet>
            <FinishChat id={id} />
          </>
        }
      />
      <aside className="hidden lg:block">
        <div className="sticky top-24 flex max-h-[calc(100dvh-7.5rem)] flex-col gap-5 overflow-y-auto pb-1">
          {side}
        </div>
      </aside>
    </div>
  );
}

/** A colleague has it now, or it is gone: the same words for both, and a way on. */
async function NotYourChat() {
  const t = await getTranslations("admin.support");
  return (
    <AdminPage title={t("title")} back={{ href: "/admin/support", label: t("tabs.chats") }}>
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={MessagesSquare}
          title={t("notYours")}
          hint={t("notYoursHint")}
          action={
            <Button asChild>
              <Link href="/admin/support">{t("backToChats")}</Link>
            </Button>
          }
        />
      </div>
    </AdminPage>
  );
}

function ChatSkeleton() {
  return (
    <div className={frame} aria-hidden>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pt-4">
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-12 w-2/3 rounded-2xl" />
        <Skeleton className="ms-auto h-12 w-1/2 rounded-2xl" />
        <Skeleton className="h-16 w-3/4 rounded-2xl" />
      </div>
      <div className="hidden flex-col gap-5 lg:flex">
        <div className="glass-panel h-72 rounded-xl" />
        <div className="glass-panel h-56 rounded-xl" />
      </div>
    </div>
  );
}
