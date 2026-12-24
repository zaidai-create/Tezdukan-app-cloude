import { Users } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { storageUrl } from "@/features/ordering/images";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, oneOf, pageOf, type SearchParams } from "../core/params";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { DownloadButton } from "../ui/file-buttons";
import { ListPanel, ListRow, NothingHere, Pager } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { PhoneText } from "../ui/phone-text";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { getPeople, PEOPLE_PER_PAGE, peopleViews, type PersonRow } from "./data";
import { Leaving } from "./leaving";

const path = "/admin/users";
const columns =
  "gap-x-3 grid-cols-[44px_minmax(0,1fr)_auto] lg:gap-x-6 lg:grid-cols-[44px_minmax(0,1.8fr)_minmax(0,1.2fr)_88px_128px_128px_136px]";

/** Everyone with an account: what they do here, what they bought, and who is blocked. */
export function PeoplePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={10} />}>
      <People searchParams={searchParams} />
    </Suspense>
  );
}

async function People({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "people", "orders", "support", "money")) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const view = oneOf(peopleViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const { counts, total, rows } = await getPeople({ query, view }, page);

  return (
    <AdminPage
      title={t("users.title")}
      hint={t("users.hint")}
      actions={
        hasDesk(access, "people") ? (
          <DownloadButton href={hrefWith("/admin/export/people", params, { page: null })} />
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <SearchField label={t("users.search")} placeholder={t("users.search")} />
        <Segments
          label={t("catalog.viewsLabel")}
          items={peopleViews.map((item) => ({
            href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
            label: t(`users.views.${item}`),
            active: item === view,
            count: counts[item] ?? 0,
            alert: item === "leaving",
          }))}
        />
      </div>
      {view === "leaving" ? (
        <Leaving mayDecide={hasDesk(access, "people")} />
      ) : rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={Users}
            title={t("users.noMatch")}
            hint={query ? t("shops.noMatchHint") : undefined}
          />
        </div>
      ) : (
        <ListPanel
          label={t("users.title")}
          columns={columns}
          titles={[
            { label: "" },
            { label: t("fields.name") },
            { label: t("users.role") },
            { label: t("users.ordersTitle"), end: true },
            { label: t("users.spent"), end: true },
            { label: t("users.joinedTitle") },
            { label: t("users.seenTitle") },
          ]}
          footer={
            <Pager path={path} params={params} page={page} size={PEOPLE_PER_PAGE} total={total} />
          }
        >
          {rows.map((row) => (
            <Person key={row.id} t={t} row={row} />
          ))}
        </ListPanel>
      )}
    </AdminPage>
  );
}

function Person({ t, row }: { t: T; row: PersonRow }) {
  const name = row.full_name || t("users.noName");
  const avatar = storageUrl(row.avatar_path, "shop-media");
  const roles = [
    row.on_team ? t("users.roles.team") : null,
    row.in_dukan ? t("users.roles.dukandar") : null,
    row.in_org ? t("users.roles.distributor") : null,
  ].filter((role) => role !== null);
  return (
    <ListRow href={`${path}/${row.id}`} columns={columns}>
      <Avatar className="size-11">
        {avatar ? <AvatarImage src={avatar} alt="" /> : null}
        <AvatarFallback name={name} />
      </Avatar>
      <span className="min-w-0">
        <span dir="auto" className="block truncate text-match text-base font-semibold text-ink">
          {name}
        </span>
        <span className="block truncate text-sm text-muted">
          {row.phone ? <PhoneText phone={row.phone} /> : "–"}
          <span className="lg:hidden">{roles.length > 0 ? ` · ${roles.join(" · ")}` : null}</span>
        </span>
      </span>
      <span className="hidden min-w-0 flex-wrap items-center gap-1.5 lg:flex">
        {row.blocked ? <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge> : null}
        <span className="truncate text-base text-ink">
          {roles.length > 0 ? roles.join(" · ") : t("users.roles.customer")}
        </span>
      </span>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatNumber(row.orders)}
      </span>
      <span className="num hidden text-end text-base font-semibold text-ink lg:block">
        {formatRs(row.spent_paisa)}
      </span>
      <span className="num hidden text-base text-ink lg:block">{formatDate(row.created_at)}</span>
      <span className="hidden truncate text-base text-muted lg:block">
        {row.last_seen_at ? <Ago value={row.last_seen_at} /> : "–"}
      </span>
      <span className="flex flex-col items-end gap-1 lg:hidden">
        {row.blocked ? (
          <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge>
        ) : (
          <>
            <span className="num text-sm font-semibold text-ink">{formatRs(row.spent_paisa)}</span>
            <span className="num text-sm text-muted">
              {t("list.orders", { count: row.orders })}
            </span>
          </>
        )}
      </span>
    </ListRow>
  );
}
