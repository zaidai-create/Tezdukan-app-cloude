import { getMessages } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Skeleton } from "@/components/ui/skeleton";
import { ChatThread } from "@/features/chat/components/chat-thread";
import { getConversation } from "@/features/chat/data";
import { getAdminAccess, hasDesk } from "../access";
import { idOf } from "../core/params";
import { NotYourDesk } from "../ui/page";
import { getChatOwner } from "./data";
import { DetailsSheet } from "./details-sheet";
import { FinishChat } from "./finish-chat";
import { Who } from "./who";

type PageParams = Promise<{ id: string }>;
const frame =
  "mx-auto -mb-12 grid w-full max-w-[1320px] grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:px-6 lg:pt-6";
const repliesSchema = z.record(z.string(), z.string()).catch({});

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
  if (!owner) notFound();
  const [detail, messages] = await Promise.all([getConversation(id, "staff"), getMessages()]);
  const who = (
    <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
      <Who owner={owner} access={access} />
    </Suspense>
  );
  return (
    <div className={frame}>
      <ChatThread
        // Finished and opened again: start from what the database says.
        key={`${id}-${detail.conversation.status}`}
        initial={detail}
        backHref="/admin/support"
        quickReplies={Object.values(repliesSchema.parse(messages.chat.quick.staff))}
        orderBasePath="/admin/orders/b2b"
        supportWhatsapp={null}
        as="staff"
        actions={
          <>
            <DetailsSheet>{who}</DetailsSheet>
            <FinishChat id={id} />
          </>
        }
      />
      <aside className="hidden lg:block">
        <div className="sticky top-24 flex max-h-[calc(100dvh-7.5rem)] flex-col gap-5 overflow-y-auto pb-1">
          {who}
        </div>
      </aside>
    </div>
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
