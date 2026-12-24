import { cn } from "cn";
import { Bot, LifeBuoy } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { storageUrl } from "@/features/ordering/images";
import { formatNumber } from "@/lib/format";
import { getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, oneOf, pageOf, type SearchParams } from "../core/params";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { ListPanel, ListRow, NothingHere, Pager } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { type ChatRow, CHATS_PER_PAGE, chatViews, getChats } from "./data";

const path = "/admin/support";
const columns =
  "gap-x-3 grid-cols-[48px_minmax(0,1fr)_auto] lg:gap-x-6 lg:grid-cols-[48px_minmax(0,1fr)_minmax(0,2fr)_150px_130px]";
const tones = { waiting: "warning", answered: "success", tez: "neutral", done: "neutral" } as const;

/** Everyone who wrote to TezDukan, those waiting longest first. */
export function SupportPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Chats searchParams={searchParams} />
    </Suspense>
  );
}

async function Chats({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "support")) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const view = oneOf(chatViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getChats({ query, view }, page);

  return (
    <AdminPage title={t("support.title")} hint={t(`support.hints.${view}`)}>
      <SearchField label={t("support.search")} placeholder={t("support.search")} />
      <Segments
        label={t("support.title")}
        items={chatViews.map((item) => ({
          href: hrefWith(path, params, {
            view: item === chatViews[0] ? null : item,
            page: null,
          }),
          label: t(`support.views.${item}`),
          active: item === view,
          count: counts[item],
          alert: item === "waiting" && counts[item] > 0,
        }))}
      />
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={LifeBuoy}
            title={query ? t("support.noMatch") : t(`support.none.${view}`)}
          />
        </div>
      ) : (
        <ListPanel
          label={t("support.title")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("support.lastWords") },
            { label: t("fields.status") },
            { label: t("support.when") },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={CHATS_PER_PAGE} total={total} />
          }
        >
          {rows.map((chat) => (
            <Chat key={chat.id} t={t} chat={chat} />
          ))}
        </ListPanel>
      )}
    </AdminPage>
  );
}

async function Chat({ t, chat }: { t: T; chat: ChatRow }) {
  const words = await getTranslations("chat");
  const picture = storageUrl(chat.counterpart.image_path, "shop-media");
  const kind = chat.shop_id ? "shop" : chat.org_id ? "org" : "person";
  const said =
    chat.last_message_preview === "support_auto_reply"
      ? words("autoReply")
      : chat.last_message_preview;
  const by =
    chat.last_sender_side === "staff"
      ? t("support.byTeam")
      : chat.last_sender_side === "assistant"
        ? t("support.byTez")
        : null;
  return (
    <ListRow href={`${path}/${chat.id}`} columns={columns}>
      <Avatar className="size-12">
        {picture ? <AvatarImage src={picture} alt="" /> : null}
        <AvatarFallback name={chat.counterpart.name} />
      </Avatar>
      <span className="min-w-0">
        <span
          dir="auto"
          className={cn(
            "block truncate match-parent text-base text-ink",
            chat.unread > 0 ? "font-bold" : "font-semibold",
          )}
        >
          {chat.counterpart.name}
        </span>
        <span className="block truncate text-sm text-muted">{t(`support.kinds.${kind}`)}</span>
      </span>
      <span className="order-last col-span-full flex min-w-0 items-center gap-2 lg:order-none lg:col-span-1">
        <span
          dir="auto"
          className={cn(
            "line-clamp-2 min-w-0 flex-1 match-parent text-base lg:line-clamp-1",
            chat.unread > 0 ? "text-ink" : "text-muted",
          )}
        >
          {by ? `${by}: ` : null}
          {said || "–"}
        </span>
        {chat.unread > 0 ? (
          <span className="num flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-action px-1.5 text-sm font-bold text-on-action">
            {formatNumber(chat.unread)}
            <span className="sr-only">{` ${words("unread", { count: chat.unread })}`}</span>
          </span>
        ) : null}
      </span>
      <span className="flex flex-col items-end gap-1 lg:items-start">
        <StatusBadge
          tone={tones[chat.state]}
          icon={chat.state === "tez" ? Bot : undefined}
          className="whitespace-nowrap"
        >
          {t(`support.states.${chat.state}`)}
        </StatusBadge>
        {chat.last_message_at ? (
          <Ago value={chat.last_message_at} className="text-sm text-muted lg:hidden" />
        ) : null}
      </span>
      <span className="hidden truncate text-base text-ink lg:block">
        {chat.last_message_at ? <Ago value={chat.last_message_at} /> : null}
      </span>
    </ListRow>
  );
}
