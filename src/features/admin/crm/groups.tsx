import { cn } from "cn";
import { BellRing, Send, UsersRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { formatPkMobile } from "@/lib/phone";
import { type AdminAccess, hasDesk, mayLookUp } from "../access";
import { first, hrefWith, oneOf, pageOf, type Params } from "../core/params";
import { customerScreens } from "../core/places";
import { getSettings } from "../settings/data";
import { DraftProvider } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups } from "../settings/groups";
import { teamSpecs } from "../settings/team-groups";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { DownloadButton } from "../ui/download-button";
import { FilterPick } from "../ui/filter-pick";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { IconTile } from "../ui/panel";
import { SearchField } from "../ui/search-field";
import { getGroupPeople, getGroups, PEOPLE_PER_PAGE } from "./data";
import { GroupRules } from "./group-rules";
import { groupLooks } from "./looks";
import { MessageSheet } from "./message-sheet";
import { customerGroups, type CustomerGroup, type GroupLimits, groupSorts } from "./schemas";

const path = "/admin/crm";
const columns =
  "lg:gap-x-6 lg:grid-cols-[minmax(0,1.6fr)_56px_100px_minmax(0,1fr)_minmax(0,1.2fr)]";

/** Who belongs to a group, said with the numbers it goes by. */
export function groupHint(t: T, group: CustomerGroup, limits: GroupLimits): string {
  return t(`crm.groups.hints.${group}`, {
    regular: limits.regular_orders,
    vip: limits.vip_orders,
    spend: `\u2068${formatRs(limits.vip_spend_paisa)}\u2069`,
    fresh: limits.new_days,
    quiet: limits.quiet_days,
    lost: limits.lost_days,
  });
}

/** Customers by how they buy, and one message to any group of them. */
export async function CustomersTab({
  t,
  params,
  access,
}: {
  t: T;
  params: Params;
  access: AdminAccess;
}) {
  const tag = first(params.tag)?.slice(0, 24) || undefined;
  const group = tag ? null : oneOf(customerGroups, params.group);
  const sort = oneOf(groupSorts, params.sort);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const [groups, people, settings] = await Promise.all([
    getGroups(),
    getGroupPeople({ group, tag, query, sort }, page),
    getSettings(),
  ]);
  const chosen = groups.groups.find((item) => item.group === group);
  const tagged = groups.tags.find((item) => item.tag === tag);
  const size = chosen?.people ?? tagged?.people ?? 0;
  const mayOpen = mayLookUp(access);
  const maySend = hasDesk(access, "crm", "growth");
  const rules = settings.customers;

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.3fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <nav aria-label={t("crm.tabs.customers")} className="glass-panel rounded-xl p-1.5">
            <ul className="flex flex-col max-lg:grid max-lg:grid-cols-2">
              {groups.groups.map((item) => {
                const look = groupLooks[item.group];
                const share = groups.total > 0 ? item.people / groups.total : 0;
                const active = item.group === group;
                return (
                  <li key={item.group}>
                    <Link
                      href={hrefWith(path, {}, { tab: "customers", group: item.group })}
                      scroll={false}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-14 items-center gap-3 rounded-lg px-2.5 py-2 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active ? "glass-chip" : "hover:bg-glass-hover",
                      )}
                    >
                      <IconTile icon={look.icon} colour={look.colour} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 text-base leading-tight font-semibold text-ink">
                            {t(`crm.groups.names.${item.group}`)}
                          </span>
                          <span className="num shrink-0 text-base font-semibold text-ink">
                            {formatNumber(item.people)}
                          </span>
                        </span>
                        <span
                          aria-hidden
                          className="mt-1.5 block h-1.5 rounded-full bg-glass-well max-sm:hidden"
                        >
                          <span
                            className="block h-full rounded-full bg-chart-1"
                            style={{ width: `${item.people > 0 ? Math.max(share * 100, 3) : 0}%` }}
                          />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {groups.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 border-t border-glass-line px-2.5 pt-3 pb-2">
                {groups.tags.map((item) => (
                  <Link
                    key={item.tag}
                    href={hrefWith(path, {}, { tab: "customers", tag: item.tag })}
                    scroll={false}
                    aria-current={item.tag === tag ? "page" : undefined}
                    className="inline-flex h-9 max-w-full items-center gap-1.5 rounded-full bg-glass-well px-3 text-sm font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-strong"
                  >
                    <bdi className="truncate">{item.tag}</bdi>
                    <span className="num font-normal opacity-80">{formatNumber(item.people)}</span>
                  </Link>
                ))}
              </div>
            ) : null}
          </nav>
        </div>
        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3 px-1">
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="font-heading text-xl font-semibold text-ink">
                {group ? t(`crm.groups.names.${group}`) : <bdi>{tag}</bdi>}
              </h2>
              <p className="text-sm text-pretty text-muted">
                {group ? groupHint(t, group, groups.limits) : t("crm.groups.tagHint")}
              </p>
              {chosen && chosen.people > 0 ? (
                <p className="num mt-1 text-sm text-ink">
                  {t("crm.groups.worth", {
                    spent: `\u2068${formatRs(chosen.spent_paisa)}\u2069`,
                    orders: chosen.orders,
                    push: chosen.with_push,
                  })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <DownloadButton
                href={hrefWith("/admin/export/group", {}, { group, tag, q: query, sort })}
              />
              {maySend && size > 0 ? (
                <MessageSheet
                  key={group ?? tag}
                  group={group}
                  tag={tag ?? null}
                  name={group ? t(`crm.groups.names.${group}`) : (tag ?? "")}
                  people={size}
                  mayGive={hasDesk(access, "growth")}
                  places={customerScreens(t)}
                >
                  <Send aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
                  {t("crm.groups.message")}
                </MessageSheet>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchField label={t("users.search")} placeholder={t("users.search")} />
            <FilterPick
              param="sort"
              label={t("shops.sort")}
              options={groupSorts.map((item) => ({
                value: item,
                label: t(`crm.groups.sorts.${item}`),
              }))}
            />
          </div>
          {people.rows.length === 0 ? (
            <div className="glass-panel rounded-xl">
              <NothingHere
                icon={UsersRound}
                title={query ? t("users.noMatch") : t("crm.groups.empty")}
              />
            </div>
          ) : (
            <ListPanel
              label={group ? t(`crm.groups.names.${group}`) : (tag ?? "")}
              columns={columns}
              titles={[
                { label: t("fields.name") },
                { label: t("kpi.orders"), end: true },
                { label: t("users.spent"), end: true },
                { label: t("users.lastOrder") },
                { label: t("crm.groups.favourite") },
              ]}
              footer={
                <Pager
                  path={path}
                  params={params}
                  page={page}
                  size={PEOPLE_PER_PAGE}
                  total={people.total}
                />
              }
            >
              {people.rows.map((person) => {
                const name =
                  person.name ?? (person.phone ? formatPkMobile(person.phone) : t("users.noName"));
                const who = (
                  <span className="flex min-w-0 items-center gap-3">
                    <Avatar className="size-10 shrink-0">
                      <AvatarFallback name={name} />
                    </Avatar>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          dir="auto"
                          className="truncate match-parent text-base font-semibold text-ink"
                        >
                          {name}
                        </span>
                        {person.with_push ? (
                          <BellRing
                            aria-label={t("users.push")}
                            className="size-3.5 shrink-0 text-muted"
                            strokeWidth={1.75}
                          />
                        ) : null}
                      </span>
                      {person.name && person.phone ? (
                        <bdi dir="ltr" className="num block w-fit text-sm text-muted">
                          {formatPkMobile(person.phone)}
                        </bdi>
                      ) : null}
                      {person.tags.length > 0 ? (
                        <span dir="auto" className="block truncate match-parent text-sm text-muted">
                          {person.tags.join(" · ")}
                        </span>
                      ) : null}
                      {person.blocked ? (
                        <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge>
                      ) : null}
                    </span>
                  </span>
                );
                return (
                  <PlainRow key={person.id} columns={columns}>
                    {mayOpen ? <RowLink href={`/admin/users/${person.id}`}>{who}</RowLink> : who}
                    <span className="num hidden text-end text-base text-ink lg:block">
                      {formatNumber(person.orders)}
                    </span>
                    <span className="num text-end text-base font-semibold text-ink">
                      {formatRs(person.spent_paisa)}
                      <span className="block text-sm font-normal text-muted lg:hidden">
                        {t("list.orders", { count: person.orders })}
                      </span>
                    </span>
                    <span className="hidden truncate text-base text-ink lg:block">
                      {person.last_at ? <Ago value={person.last_at} /> : "–"}
                    </span>
                    <span
                      dir="auto"
                      className="hidden truncate match-parent text-base text-ink lg:block"
                    >
                      {person.shop?.name ?? "–"}
                    </span>
                  </PlainRow>
                );
              })}
            </ListPanel>
          )}
        </section>
      </div>
      {rules ? (
        <DraftProvider groups={draftGroups(["customers"], teamSpecs(t), settings)}>
          <GroupRules />
          <DraftBar />
        </DraftProvider>
      ) : null}
    </>
  );
}
