import { History, Repeat2, UsersRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatPkMobile } from "@/lib/phone";
import { getAdminAccess, hasDesk } from "../access";
import { PlannedStrip } from "../activity/planned";
import { getShelves } from "../catalog/data";
import { first, oneOf, type SearchParams } from "../core/params";
import { customerScreens, orgScreens } from "../core/places";
import { getPromotions } from "../promotions/data";
import type { T } from "../promotions/fields";
import { customerPlaces, dukanPlaces } from "../promotions/places";
import { Ago } from "../ui/ago";
import { NothingHere } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { Composer, type Draft } from "./composer";
import { type Broadcast, getBroadcasts } from "./data";
import { audiences } from "./schemas";

const path = "/admin/broadcast";

/** Messages to people's phones: a group, or one person. */
export function BroadcastPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <BroadcastDesk searchParams={searchParams} />
    </Suspense>
  );
}

async function BroadcastDesk({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "growth")) return <NotYourDesk />;
  const [t, params, history, promotions, shelves] = await Promise.all([
    getTranslations("admin"),
    searchParams,
    getBroadcasts(),
    getPromotions(),
    getShelves(),
  ]);
  const customers = customerPlaces(t, shelves, promotions);
  const dukandars = dukanPlaces(t, shelves, promotions);
  const text = (name: string, most: number) => (first(params[name]) ?? "").slice(0, most);
  const phone = text("phone", 20);
  const start: Draft = {
    audience: oneOf(audiences, params.to),
    phone: phone ? formatPkMobile(phone) : "",
    title: text("title", 80),
    body: text("body", 300),
    link: text("link", 300),
  };

  return (
    <AdminPage title={t("broadcast.title")} hint={t("broadcast.subtitle")}>
      <Composer
        // Another message to start from (a coupon, one sent before) begins the form again.
        key={JSON.stringify(start)}
        start={start}
        places={{
          customers,
          dukandars,
          distributors: orgScreens(t),
          everyone: customerScreens(t),
          one: [...customers, ...dukandars, ...orgScreens(t)],
        }}
      />
      <PlannedStrip kind="broadcast" />
      <Panel
        icon={History}
        colour="teal"
        title={t("broadcast.history")}
        hint={t("broadcast.historyHint")}
        flush
      >
        {history.length === 0 ? (
          <NothingHere
            icon={History}
            title={t("broadcast.historyEmpty")}
            hint={t("broadcast.historyEmptyHint")}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
            {history.map((item) => (
              <SentRow key={item.id} t={t} item={item} />
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  );
}

function SentRow({ t, item }: { t: T; item: Broadcast }) {
  const group = item.grp
    ? { name: t(`crm.groups.names.${item.grp}`), query: `group=${item.grp}` }
    : item.tag
      ? { name: item.tag, query: new URLSearchParams({ tag: item.tag }).toString() }
      : null;
  const again = new URLSearchParams({
    to: item.audience === "one" ? "customers" : item.audience,
    title: item.title,
    body: item.body,
    ...(item.link ? { link: item.link } : null),
  });
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3.5 lg:px-5">
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-ink">
          <bdi>{item.title}</bdi>
        </p>
        <p dir="auto" className="line-clamp-2 match-parent text-base text-pretty text-ink/80">
          {item.body}
        </p>
        <p className="mt-1 text-sm text-pretty text-muted">
          <bdi>
            {item.audience === "one"
              ? (item.to_name ?? t("broadcast.audience.one"))
              : (group?.name ?? t(`broadcast.audience.${item.audience}`))}
          </bdi>
          {" · "}
          <span className="num">
            {t("broadcast.result", {
              sent: item.sent_count,
              push: item.push_count,
              opened: item.opened,
            })}
            {item.code ? (
              <>
                {" · "}
                {t("broadcast.couponOrders", { count: item.coupon_orders })}
              </>
            ) : null}
          </span>
          {" · "}
          <Ago value={item.created_at} />
          {item.by_name ? (
            <>
              {" · "}
              <bdi>{item.by_name}</bdi>
            </>
          ) : null}
        </p>
      </div>
      <Button asChild variant="ghost" size="icon">
        {group ? (
          <Link href={`/admin/crm?tab=customers&${group.query}`}>
            <UsersRound aria-hidden strokeWidth={1.75} />
            <span className="sr-only">{t("broadcast.openGroup", { name: group.name })}</span>
          </Link>
        ) : (
          <Link href={`${path}?${again}`}>
            <Repeat2 aria-hidden strokeWidth={1.75} />
            <span className="sr-only">{t("broadcast.again", { title: item.title })}</span>
          </Link>
        )}
      </Button>
    </li>
  );
}
