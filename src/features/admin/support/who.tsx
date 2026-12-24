import { ArrowUpRight, type LucideIcon, ShoppingBag, Store, Truck, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import type { AdminAccess } from "../access";
import { AboutPanel } from "../crm/about-panel";
import { GiftButton } from "../crm/gift-sheet";
import { getOrders, type OrderRow } from "../orders/data";
import { getOrg } from "../orgs/data";
import { getPerson } from "../people/data";
import { getShop } from "../shops/data";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { ContactLinks, contactPill } from "../ui/contact";
import { Facts, Panel, type TileColour } from "../ui/panel";
import { ApprovalTag, OrderTag } from "../ui/tags";
import type { getChatOwner } from "./data";

type Owner = NonNullable<Awaited<ReturnType<typeof getChatOwner>>>;
const LAST = 5;

/** Who the chat is with, and their last orders: what an answer usually needs. */
export async function Who({ owner, access }: { owner: Owner; access: AdminAccess }) {
  const t = await getTranslations("admin");
  if (owner.shop_id) {
    const [shop, orders] = await Promise.all([
      getShop(owner.shop_id),
      getOrders({ shop: owner.shop_id }, 1, LAST),
    ]);
    if (!shop) return null;
    return (
      <>
        <About
          t={t}
          icon={Store}
          colour="green"
          kind="shop"
          name={shop.name}
          href={`/admin/shops/${shop.id}`}
          tags={<ApprovalTag status={shop.status} />}
          contact={
            <ContactLinks
              phone={shop.phone ?? shop.owner?.phone ?? null}
              whatsapp={shop.whatsapp}
              lat={shop.lat}
              lng={shop.lng}
            />
          }
          facts={[
            { label: t("fields.area_id"), value: shop.area ? <bdi>{shop.area}</bdi> : null },
            {
              label: t("support.owner"),
              value: shop.owner?.name ? <bdi>{shop.owner.name}</bdi> : null,
            },
            { label: t("users.joinedTitle"), value: formatDate(shop.created_at) },
            {
              label: t("support.orders30"),
              value: `${formatNumber(shop.stats.orders_30d)} · ${formatRs(shop.stats.sales_30d)}`,
            },
          ]}
        />
        <AboutPanel
          t={t}
          access={access}
          subject={{ kind: "shop", id: shop.id, name: shop.name }}
        />
        <LastOrders t={t} rows={orders.rows} />
      </>
    );
  }
  if (owner.org_id) {
    const [org, orders] = await Promise.all([
      getOrg(owner.org_id),
      getOrders({ org: owner.org_id }, 1, LAST),
    ]);
    if (!org) return null;
    return (
      <>
        <About
          t={t}
          icon={Truck}
          colour="amber"
          kind="org"
          name={org.name}
          href={`/admin/distributors/${org.id}`}
          tags={<ApprovalTag status={org.status} />}
          contact={<ContactLinks phone={org.phone} lat={org.lat} lng={org.lng} />}
          facts={[
            { label: t("fields.area_id"), value: org.area ? <bdi>{org.area}</bdi> : null },
            { label: t("users.joinedTitle"), value: formatDate(org.created_at) },
            {
              label: t("support.orders30"),
              value: `${formatNumber(org.stats.orders_30d)} · ${formatRs(org.stats.sales_30d)}`,
            },
          ]}
        />
        <AboutPanel t={t} access={access} subject={{ kind: "org", id: org.id, name: org.name }} />
        <LastOrders t={t} rows={orders.rows} />
      </>
    );
  }
  if (!owner.user_id) return null;
  const [person, orders] = await Promise.all([
    getPerson(owner.user_id),
    getOrders({ person: owner.user_id }, 1, LAST),
  ]);
  if (!person) return null;
  const name = person.full_name || t("users.noName");
  return (
    <>
      <About
        t={t}
        icon={UserRound}
        colour="ocean"
        kind="person"
        name={name}
        href={`/admin/users/${person.id}`}
        tags={person.block ? <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge> : null}
        contact={
          <ContactLinks phone={person.phone}>
            {person.team ? null : (
              <GiftButton
                person={{ id: person.id, name }}
                variant="ghost"
                className={contactPill}
              />
            )}
          </ContactLinks>
        }
        facts={[
          { label: t("users.joinedTitle"), value: formatDate(person.created_at) },
          {
            label: t("fields.locale"),
            value: t(`options.locale.${person.locale}` as "options.locale.en"),
          },
          { label: t("users.ordersTitle"), value: formatNumber(person.stats.orders) },
          { label: t("users.spent"), value: formatRs(person.stats.spent_paisa) },
        ]}
      />
      <AboutPanel t={t} access={access} subject={{ kind: "person", id: person.id, name }} />
      <LastOrders t={t} rows={orders.rows} />
    </>
  );
}

function About({
  t,
  icon,
  colour,
  kind,
  name,
  href,
  tags,
  contact,
  facts,
}: {
  t: T;
  icon: LucideIcon;
  colour: TileColour;
  kind: "shop" | "org" | "person";
  name: string;
  href: string;
  tags: ReactNode;
  contact: ReactNode;
  facts: { label: string; value: ReactNode }[];
}) {
  return (
    <Panel
      icon={icon}
      colour={colour}
      title={<bdi>{name}</bdi>}
      hint={t(`support.kinds.${kind}`)}
      action={
        <Button asChild variant="ghost" size="icon-sm" className="rounded-full">
          <Link href={href} aria-label={t("support.open", { name })}>
            <ArrowUpRight aria-hidden className="rtl:-scale-x-100" strokeWidth={1.75} />
          </Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {tags ? <div className="flex flex-wrap gap-2">{tags}</div> : null}
        {contact}
        <Facts items={facts} empty={t("describe.empty")} />
      </div>
    </Panel>
  );
}

function LastOrders({ t, rows }: { t: T; rows: OrderRow[] }) {
  return (
    <Panel icon={ShoppingBag} colour="teal" title={t("users.latestOrders")} flush>
      {rows.length === 0 ? (
        <p className="px-4 pb-5 text-base text-muted lg:px-5">{t("users.noOrders")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
          {rows.map((order) => (
            <li key={`${order.kind}-${order.id}`}>
              <Link
                href={`/admin/orders/${order.kind}/${order.id}`}
                className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-5"
              >
                <span className="min-w-0">
                  <span
                    dir="auto"
                    className="num block truncate match-parent font-semibold text-ink"
                  >
                    {order.number}
                  </span>
                  <span className="num block text-sm text-muted">
                    {formatRs(order.total_paisa)}
                    {" · "}
                    <Ago value={order.created_at} />
                  </span>
                </span>
                <OrderTag kind={order.kind} status={order.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
