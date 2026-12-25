import { BadgeCheck, Store, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { getAdminAccess, hasDesk } from "../access";
import { Ago } from "../ui/ago";
import { ContactLinks } from "../ui/contact";
import { NothingHere } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { IconTile, Panel, Row, Rows } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { StatusActions } from "../ui/status-actions";
import { documentPaths, documentViews, getApprovals, signDocuments, type Waiting } from "./data";
import { Documents } from "./documents";

/** New dukans and distributors: their papers side by side, and a yes or a no. */
export function ApprovalsPage() {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={3} />}>
      <Approvals />
    </Suspense>
  );
}

async function Approvals() {
  const access = await getAdminAccess("/admin/approvals");
  if (!hasDesk(access, "people")) return <NotYourDesk />;
  const [t, { shops, orgs, auto_approve }] = await Promise.all([
    getTranslations("admin"),
    getApprovals(),
  ]);
  const signed = await signDocuments(
    [...shops, ...orgs].flatMap((item) => (item.documents ? documentPaths(item.documents) : [])),
  );
  const groups = [
    { entity: "shop" as const, title: t("approvals.dukans", { count: shops.length }), rows: shops },
    {
      entity: "org" as const,
      title: t("approvals.distributors", { count: orgs.length }),
      rows: orgs,
    },
  ].filter((group) => group.rows.length > 0);

  return (
    <AdminPage title={t("approvals.title")} hint={t("approvals.subtitle")}>
      <Panel flush>
        <Rows className="border-t-0">
          <Row
            icon={BadgeCheck}
            colour="ocean"
            label={t("approvals.autoTitle")}
            hint={auto_approve ? t("approvals.autoOn") : t("approvals.autoOff")}
            htmlFor="auto-approve"
          >
            <LiveSwitch
              id="auto-approve"
              label={t("approvals.autoTitle")}
              checked={auto_approve}
              kind="flag"
              target={{ key: "auto_approve_registrations" }}
              field="enabled"
            />
          </Row>
        </Rows>
      </Panel>
      {groups.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={BadgeCheck}
            title={t("approvals.empty")}
            hint={t("approvals.emptyHint")}
          />
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.entity} className="flex flex-col gap-3">
            <h2 className="px-1 font-heading text-xl font-semibold text-ink">{group.title}</h2>
            <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {group.rows.map((item) => (
                <WaitingCard key={item.id} entity={group.entity} item={item} signed={signed} />
              ))}
            </ul>
          </section>
        ))
      )}
    </AdminPage>
  );
}

async function WaitingCard({
  entity,
  item,
  signed,
}: {
  entity: "shop" | "org";
  item: Waiting;
  signed: Map<string, string>;
}) {
  const t = await getTranslations("admin");
  const phone = item.owner_phone ?? item.phone;
  const place = [item.address_line, item.area].filter(Boolean).join(", ");
  return (
    <li className="glass-panel flex min-w-0 flex-col gap-4 rounded-xl p-4 lg:p-5">
      <div className="flex items-start gap-3.5">
        <IconTile
          icon={entity === "shop" ? Store : Truck}
          colour={entity === "shop" ? "green" : "amber"}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-heading text-xl font-semibold text-ink">
            <Link
              href={`/admin/${entity === "shop" ? "shops" : "distributors"}/${item.id}`}
              className="outline-none hover:underline focus-visible:underline"
            >
              <bdi>{item.name}</bdi>
            </Link>
          </h3>
          <p className="flex flex-wrap gap-x-3 text-base text-muted">
            <bdi className="truncate">{item.owner_name || t("shops.noOwner")}</bdi>
            {phone ? <PhoneText phone={phone} /> : null}
          </p>
          {place ? (
            <p className="text-base text-ink">
              <bdi>{place}</bdi>
            </p>
          ) : null}
        </div>
        <Ago
          value={item.submitted_at ?? item.created_at}
          className="shrink-0 pt-1 text-sm text-muted"
        />
      </div>
      <Documents documents={documentViews(item, signed)} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-glass-line pt-4">
        <ContactLinks phone={phone} lat={item.lat} lng={item.lng} />
        <div className="flex flex-1 basis-64 gap-2">
          <StatusActions entity={entity} id={item.id} name={item.name} status="pending" block />
        </div>
      </div>
    </li>
  );
}
