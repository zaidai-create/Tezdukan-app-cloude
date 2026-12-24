import { LifeBuoy } from "lucide-react";
import { getLocale } from "next-intl/server";
import type { AdminAccess } from "../access";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import type { T } from "../shops/fields";
import { getTeam } from "../team/data";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager } from "../ui/list";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { chatColumns, ChatListRow } from "./chat-list";
import { CHATS_PER_PAGE, getChats, getHelpDesk, topicName } from "./data";
import { DutyBar } from "./duty-bar";
import { chatViews } from "./schemas";

const path = "/admin/support";

/** Everyone who wrote to TezDukan, those waiting longest first. */
export async function ChatsTab({
  t,
  params,
  access,
}: {
  t: T;
  params: Params;
  access: AdminAccess;
}) {
  const view = oneOf(chatViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const [locale, desk, team, list] = await Promise.all([
    getLocale(),
    getHelpDesk(),
    // Only owners may ask who is on the team; an employee finds their own chats under "Mine".
    access.owner ? getTeam() : [],
    getChats({ view, query, topic: first(params.topic), who: first(params.who) }, page),
  ]);
  const { counts, total, rows } = list;
  const helpers = team.filter((member) => member.desks.includes("support"));

  return (
    <>
      <DutyBar since={list.duty} count={list.on_duty} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("support.search")}
          placeholder={t("support.search")}
          className="min-w-60 flex-1"
        />
        <FilterPick
          param="topic"
          label={t("support.topic")}
          options={desk.topics.map((topic) => ({
            value: topic.id,
            label: topicName(topic, locale),
          }))}
        />
        {helpers.length > 1 ? (
          <FilterPick
            param="who"
            label={t("support.helper")}
            options={helpers.map((member) => ({
              value: member.id,
              label: member.full_name || member.phone || "–",
            }))}
          />
        ) : null}
      </div>
      <Segments
        label={t("support.tabs.chats")}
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
      <p className="-mt-1 px-1 text-base text-pretty text-muted">{t(`support.hints.${view}`)}</p>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={LifeBuoy}
            title={
              query || params.topic || params.who ? t("support.noMatch") : t(`support.none.${view}`)
            }
          />
        </div>
      ) : (
        <ListPanel
          label={t("support.tabs.chats")}
          columns={chatColumns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("support.lastWords") },
            { label: t("support.helper") },
            { label: t("fields.status") },
            { label: "" },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={CHATS_PER_PAGE} total={total} />
          }
        >
          {rows.map((chat) => (
            <ChatListRow
              key={chat.id}
              t={t}
              chat={chat}
              topics={desk.topics}
              me={access.session.userId}
            />
          ))}
        </ListPanel>
      )}
    </>
  );
}
