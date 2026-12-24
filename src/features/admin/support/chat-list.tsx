import { cn } from "cn";
import { Bot, Flame, Star, UserRound } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { TopicIcon } from "@/features/help/topic-icon";
import { storageUrl } from "@/features/ordering/images";
import { formatNumber } from "@/lib/format";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { PlainRow, RowLink } from "../ui/list";
import { type CareTopic, type ChatRow, topicName } from "./data";
import { TakeButton } from "./take-button";

export const chatColumns =
  "gap-x-3 grid-cols-[48px_minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[48px_minmax(0,1.1fr)_minmax(0,1.7fr)_minmax(0,0.8fr)_128px_96px]";
/** The same rows where there is only half the width (the home of an employee). */
export const slimColumns = "gap-x-3 grid-cols-[48px_minmax(0,1fr)_auto]";

/** One chat: who, about what, their last words, who answers and how long they have waited. */
export async function ChatListRow({
  t,
  chat,
  topics,
  me,
  slim = false,
}: {
  t: T;
  chat: ChatRow;
  topics: CareTopic[];
  me: string;
  slim?: boolean;
}) {
  const [words, locale] = await Promise.all([getTranslations("chat"), getLocale()]);
  const picture = storageUrl(chat.counterpart.image_path, "shop-media");
  const kind = chat.shop_id ? "shop" : chat.org_id ? "org" : "person";
  const topic = topics.find((item) => item.id === chat.topic_id);
  const href = `/admin/support/${chat.id}`;
  const open = chat.case && chat.case.closed_at === null ? chat.case : null;
  const free = open !== null && open.assigned === null;
  const waiting = chat.state === "waiting" ? (open?.waiting_since ?? null) : null;
  const when = waiting ?? chat.last_message_at;
  const by =
    chat.last_sender_side === "staff"
      ? t("support.byTeam")
      : chat.last_sender_side === "assistant"
        ? t("support.byTez")
        : null;
  // System lines are kept as codes; the state beside them already says what happened.
  const said =
    chat.last_sender_side === "system" || chat.last_message_preview?.startsWith("support_")
      ? null
      : chat.last_message_preview;
  const helper = open?.assigned
    ? open.mine
      ? t("support.you")
      : open.assigned.name
    : free
      ? t("support.nobody")
      : (chat.case?.assigned?.name ?? null);

  return (
    <PlainRow columns={slim ? slimColumns : chatColumns}>
      <Avatar className="size-12 self-start lg:self-center">
        {picture ? <AvatarImage src={picture} alt="" /> : null}
        <AvatarFallback name={chat.counterpart.name} />
      </Avatar>
      <RowLink href={href}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            dir="auto"
            className={cn(
              "min-w-0 truncate match-parent text-base text-ink",
              chat.unread > 0 ? "font-bold" : "font-semibold",
            )}
          >
            {chat.counterpart.name}
          </span>
          {open?.priority === "urgent" ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-danger-ink">
              <Flame aria-hidden className="size-4" strokeWidth={1.75} />
              <span className="max-sm:sr-only">{t("support.urgent")}</span>
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
          {topic ? (
            <>
              <TopicIcon icon={topic.icon} className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{topicName(topic, locale)}</span>
            </>
          ) : (
            <span className="min-w-0 truncate">{t(`support.kinds.${kind}`)}</span>
          )}
        </span>
      </RowLink>
      <span
        className={cn(
          "order-last col-span-2 col-start-2 flex min-w-0 items-center gap-2",
          !slim && "lg:order-none lg:col-span-1 lg:col-start-auto",
        )}
      >
        <span
          dir="auto"
          className={cn(
            "line-clamp-2 min-w-0 flex-1 match-parent text-base",
            !slim && "lg:line-clamp-1",
            chat.unread > 0 ? "text-ink" : "text-muted",
          )}
        >
          {by && said ? `${by}: ` : null}
          {said || "–"}
        </span>
        {chat.unread > 0 ? (
          <span className="num flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-action px-1.5 text-sm font-bold text-on-action">
            {formatNumber(chat.unread)}
            <span className="sr-only">{` ${words("unread", { count: chat.unread })}`}</span>
          </span>
        ) : null}
      </span>
      {slim ? null : (
        <span className="hidden min-w-0 items-center gap-1.5 text-base text-ink lg:flex">
          {helper ? (
            <>
              <UserRound aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
              <span dir="auto" className={cn("min-w-0 truncate", free && "text-muted")}>
                {helper}
              </span>
            </>
          ) : (
            <span className="text-muted">–</span>
          )}
        </span>
      )}
      <span className={cn("flex flex-col items-end gap-1 self-start", !slim && "lg:items-start")}>
        <StatusBadge
          tone={
            open?.late
              ? "danger"
              : chat.state === "waiting"
                ? "warning"
                : chat.state === "answered"
                  ? "success"
                  : "neutral"
          }
          icon={chat.state === "tez" ? Bot : undefined}
          className="whitespace-nowrap"
        >
          {t(open?.late ? "support.states.late" : `support.states.${chat.state}`)}
        </StatusBadge>
        {when ? (
          <Ago
            value={when}
            className={cn("text-sm", open?.late ? "font-semibold text-danger-ink" : "text-muted")}
          />
        ) : null}
      </span>
      {slim && !free ? null : (
        <span
          className={cn(
            "relative z-10 flex items-center justify-end",
            slim ? "col-span-2 col-start-2 justify-start pt-1" : "max-lg:hidden",
          )}
        >
          {free && open ? (
            <TakeButton id={open.id} me={me} open={href} />
          ) : chat.state === "done" && chat.case?.stars ? (
            <span className="num inline-flex items-center gap-1 text-base font-semibold text-ink">
              <Star aria-hidden className="size-4 fill-awning text-awning" />
              {chat.case.stars}
              <span className="sr-only">{words("rate.stars", { count: chat.case.stars })}</span>
            </span>
          ) : null}
        </span>
      )}
    </PlainRow>
  );
}
