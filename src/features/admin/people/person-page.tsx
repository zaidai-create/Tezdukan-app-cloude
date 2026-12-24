import {
  Ban,
  CalendarClock,
  LockOpen,
  MapPin,
  MessageSquareText,
  Pencil,
  ShieldCheck,
  ShoppingBag,
  Store,
  UserRound,
  UserRoundX,
  Wallet,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { storageUrl } from "@/features/ordering/images";
import { Link } from "@/i18n/navigation";
import { mapsHref } from "@/lib/contact";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk, mayLookUp } from "../access";
import { RecentChanges } from "../activity/list";
import { idOf } from "../core/params";
import { AboutPanel, LimitsPanel } from "../crm/about-panel";
import { GiftButton } from "../crm/gift-sheet";
import { mayGive } from "../crm/may-give";
import { getOrders } from "../orders/data";
import { OrderRows } from "../orders/rows";
import type { T } from "../shops/fields";
import { ActionButton } from "../ui/action-button";
import { Ago } from "../ui/ago";
import { ContactLinks, contactPill } from "../ui/contact";
import { EditSheet } from "../ui/edit-sheet";
import { NothingHere } from "../ui/list";
import { Note } from "../ui/note";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Facts, Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { Stat } from "../ui/stat";
import { ApprovalTag } from "../ui/tags";
import { type AdminPerson, getPerson } from "./data";
import { personFields } from "./fields";
import { NewPassword } from "./new-password";

type PageParams = Promise<{ id: string }>;
const LATEST = 8;

/** One person: what they bought, where they live, what they run here, and blocking them. */
export function PersonPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={6} />}>
      <Person params={params} />
    </Suspense>
  );
}

async function Person({ params }: { params: PageParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/users/${id}`);
  if (!mayLookUp(access)) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, person, orders] = await Promise.all([
    getTranslations("admin"),
    getPerson(id),
    getOrders({ person: id }, 1, LATEST),
  ]);
  if (!person) notFound();
  const mayEdit = hasDesk(access, "people");
  const name = person.full_name || t("users.noName");
  const avatar = storageUrl(person.avatar_path, "shop-media");
  const { stats } = person;

  return (
    <AdminPage
      back={{ href: "/admin/users", label: t("users.title") }}
      lead={
        <Avatar className="size-20 lg:size-24">
          {avatar ? <AvatarImage src={avatar} alt="" /> : null}
          <AvatarFallback name={name} className="text-2xl" />
        </Avatar>
      }
      title={<bdi>{name}</bdi>}
      hint={person.phone ? <PhoneText phone={person.phone} /> : null}
      tags={
        <>
          {person.block ? <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge> : null}
          {person.deletion ? (
            <StatusBadge tone="warning">{t("users.views.leaving")}</StatusBadge>
          ) : null}
          {person.team ? (
            <StatusBadge tone="neutral" icon={ShieldCheck}>
              {t(`users.team.${person.team.role}`)}
            </StatusBadge>
          ) : null}
        </>
      }
      actions={
        <>
          {person.support_id && hasDesk(access, "support") ? (
            <Button asChild variant="secondary">
              <Link href={`/admin/support/${person.support_id}`}>
                <MessageSquareText aria-hidden strokeWidth={1.75} />
                {t("users.chat")}
              </Link>
            </Button>
          ) : null}
          {mayEdit ? (
            <>
              <BlockButton t={t} person={person} name={name} />
              {person.team || !person.phone ? null : (
                <NewPassword id={person.id} name={name} phone={person.phone} />
              )}
              <EditSheet
                entity="person"
                id={person.id}
                title={name}
                groups={personFields(t)}
                values={person}
                variant="primary"
                size="md"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                {t("catalog.editButton")}
              </EditSheet>
            </>
          ) : null}
        </>
      }
    >
      {person.block ? (
        <Note
          tone="danger"
          icon={Ban}
          title={
            person.block.reason
              ? t("list.reason", { reason: person.block.reason })
              : t("users.blockedTitle")
          }
        >
          {t("users.blockedNote", {
            date: formatDate(person.block.at),
            name: person.block.by ?? t("log.system"),
          })}
        </Note>
      ) : null}
      {person.deletion ? (
        <Note
          icon={UserRoundX}
          title={t("users.leavingTitle")}
          action={
            mayEdit ? (
              <Button asChild variant="secondary" size="sm">
                <Link href="/admin/users?view=leaving">{t("users.leavingOpen")}</Link>
              </Button>
            ) : null
          }
        >
          {person.deletion.reason ? (
            <bdi>{t("list.reason", { reason: person.deletion.reason })}</bdi>
          ) : null}
        </Note>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("users.spent")}
          value={formatRs(stats.spent_paisa)}
          icon={Wallet}
          colour="green"
        >
          <span className="num mt-1 text-sm text-muted">
            {stats.delivered > 0
              ? t("users.average", {
                  value: formatRs(Math.round(stats.spent_paisa / stats.delivered / 100) * 100),
                })
              : t("users.nothingYet")}
          </span>
        </Stat>
        <Stat
          label={t("users.ordersTitle")}
          value={formatNumber(stats.orders)}
          icon={ShoppingBag}
          colour="amber"
        >
          <span className="num mt-1 text-sm text-muted">
            {t("users.delivered", { count: stats.delivered })}
          </span>
        </Stat>
        <Stat
          label={t("users.cancelled")}
          value={formatNumber(stats.cancelled)}
          icon={Ban}
          colour="brick"
        >
          <span className="num mt-1 text-sm text-muted">
            {stats.orders > 0
              ? t("describe.percent", {
                  value: Math.round((stats.cancelled / stats.orders) * 100),
                })
              : "–"}
          </span>
        </Stat>
        <Stat
          label={t("users.lastOrder")}
          value={stats.last_order_at ? formatDate(stats.last_order_at) : "–"}
          icon={CalendarClock}
          colour="teal"
        >
          <span className="mt-1 text-sm text-muted">
            {stats.last_order_at ? <Ago value={stats.last_order_at} /> : t("users.nothingYet")}
          </span>
        </Stat>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="px-1 font-heading text-xl font-semibold text-ink">
            {t("users.latestOrders")}
          </h2>
          {orders.rows.length === 0 ? (
            <div className="glass-panel rounded-xl">
              <NothingHere icon={ShoppingBag} title={t("users.noOrders")} />
            </div>
          ) : (
            <OrderRows rows={orders.rows} label={t("users.latestOrders")} narrow />
          )}
          {orders.total > LATEST && person.phone ? (
            <Button asChild variant="ghost" size="sm" className="self-start">
              <Link
                href={`/admin/orders?kind=customer&q=${encodeURIComponent(person.phone.slice(-10))}`}
              >
                {t("users.allOrders", { count: orders.total })}
              </Link>
            </Button>
          ) : null}
        </section>
        <div className="flex min-w-0 flex-col gap-5">
          <Panel icon={UserRound} colour="ocean" title={t("users.about")}>
            <div className="flex flex-col gap-4">
              <ContactLinks phone={person.phone} notify={hasDesk(access, "growth")}>
                {person.team || !mayGive(access) ? null : (
                  <GiftButton
                    person={{ id: person.id, name }}
                    variant="ghost"
                    className={contactPill}
                  />
                )}
              </ContactLinks>
              <Facts
                empty={t("describe.empty")}
                items={[
                  { label: t("users.joinedTitle"), value: formatDate(person.created_at) },
                  {
                    label: t("users.seenTitle"),
                    value: person.last_seen_at ? <Ago value={person.last_seen_at} /> : null,
                  },
                  {
                    label: t("fields.locale"),
                    value: t(`options.locale.${person.locale}` as "options.locale.en"),
                  },
                  {
                    label: t("users.push"),
                    value: person.has_push ? t("users.pushOn") : t("users.pushOff"),
                  },
                  {
                    label: t("users.blockedBefore"),
                    value:
                      person.blocked_before > 0
                        ? t("users.times", { count: person.blocked_before })
                        : t("shops.never"),
                  },
                ]}
              />
            </div>
          </Panel>
          <AboutPanel t={t} access={access} subject={{ kind: "person", id: person.id, name }} />
          {person.team ? null : (
            <LimitsPanel t={t} access={access} person={{ id: person.id, name }} />
          )}
          <Places t={t} person={person} />
          <Addresses t={t} person={person} />
        </div>
      </div>
      <RecentChanges entityId={person.id} />
    </AdminPage>
  );
}

function BlockButton({ t, person, name }: { t: T; person: AdminPerson; name: string }) {
  // Someone on the team is taken off the team first (Team page).
  if (person.team) return null;
  const target = { id: person.id };
  if (person.block) {
    return (
      <ActionButton
        size="md"
        variant="secondary"
        change={{ kind: "block", target, patch: { blocked: false } }}
        done={t("users.unblocked")}
      >
        <LockOpen aria-hidden strokeWidth={1.75} />
        {t("users.unblock")}
      </ActionButton>
    );
  }
  return (
    <ActionButton
      size="md"
      variant="danger-soft"
      change={{ kind: "block", target, patch: { blocked: true } }}
      ask={{
        title: t("users.blockTitle", { name }),
        body: t("users.blockBody"),
        confirm: t("users.block"),
        danger: true,
      }}
      reason
      reasons={[
        t("users.reasons.refuses"),
        t("users.reasons.fake"),
        t("users.reasons.rude"),
        t("users.reasons.fraud"),
      ]}
      done={t("users.blocked")}
    >
      <Ban aria-hidden strokeWidth={1.75} />
      {t("users.block")}
    </ActionButton>
  );
}

/** Dukans and companies this person belongs to. */
async function Places({ t, person }: { t: T; person: AdminPerson }) {
  const roles = await getTranslations("members");
  const places = [
    ...person.shops.map((shop) => ({ ...shop, href: `/admin/shops/${shop.id}` })),
    ...person.orgs.map((org) => ({ ...org, href: `/admin/distributors/${org.id}` })),
  ];
  if (places.length === 0) return null;
  return (
    <Panel icon={Store} colour="green" title={t("users.places")} flush>
      <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        {places.map((place) => (
          <li key={`${place.id}-${place.role}`}>
            <Link
              href={place.href}
              className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-5"
            >
              <span className="min-w-0">
                <span
                  dir="auto"
                  className="block truncate match-parent text-base font-semibold text-ink"
                >
                  {place.name}
                </span>
                <span className="block text-sm text-muted">
                  {roles.has(place.role as "owner") ? roles(place.role as "owner") : place.role}
                </span>
              </span>
              <ApprovalTag status={place.status} />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Addresses({ t, person }: { t: T; person: AdminPerson }) {
  if (person.addresses.length === 0) return null;
  return (
    <Panel icon={MapPin} colour="brick" title={t("users.addresses")} flush>
      <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        {person.addresses.map((address) => {
          const map = mapsHref(address.lat, address.lng);
          const line = [address.line1, address.line2, address.landmark].filter(Boolean).join(", ");
          return (
            <li key={address.id} className="flex items-center gap-3 px-4 py-3 lg:px-5">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
                  <bdi>{address.label || t("orders.address")}</bdi>
                  {address.is_default ? (
                    <StatusBadge tone="neutral">{t("users.usual")}</StatusBadge>
                  ) : null}
                </span>
                <bdi className="block text-sm text-muted">{line || "–"}</bdi>
              </span>
              {map ? (
                <a
                  href={map}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${t("approvals.map")}: ${address.label || line}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MapPin aria-hidden className="size-5" strokeWidth={1.75} />
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
