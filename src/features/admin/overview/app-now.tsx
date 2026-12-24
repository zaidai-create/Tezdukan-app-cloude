import { ChevronRight, Megaphone, ShoppingBag, Truck, Wrench } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { formatRs } from "@/lib/money";
import { getPlatform } from "@/lib/platform/config";
import { announcementText, clockLabel } from "@/lib/platform/schema";
import { type AdminAccess, hasDesk } from "../access";
import { LiveSwitch } from "../ui/live-switch";
import { Panel, Row, Rows } from "../ui/panel";

/** What the app is doing right now, with the switches people reach for most. */
export async function AppNow({ access }: { access: AdminAccess }) {
  const [t, locale, platform] = await Promise.all([
    getTranslations("admin.now"),
    getLocale(),
    getPlatform(),
  ]);
  const may = hasDesk(access, "control");
  const { ordering, maintenance, announcement, delivery } = platform;
  const hours =
    ordering.opens_at && ordering.closes_at
      ? t("hours", { from: clockLabel(ordering.opens_at), to: clockLabel(ordering.closes_at) })
      : t("allDay");
  const notice = announcement.on ? announcementText(platform, locale) : null;
  const more = (href: string, label: string) => (
    <Link
      href={href}
      aria-label={label}
      className="-me-2 inline-flex size-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-glass-hover hover:text-ink"
    >
      <ChevronRight aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
    </Link>
  );

  return (
    <Panel title={t("title")} hint={t("hint")} flush>
      <Rows>
        <Row
          icon={ShoppingBag}
          colour="green"
          htmlFor="now-customer"
          label={t("customerOrders")}
          hint={ordering.customer_orders ? hours : t("paused")}
        >
          <LiveSwitch
            id="now-customer"
            label={t("customerOrders")}
            checked={ordering.customer_orders}
            kind="setting"
            target={{ key: "ordering" }}
            field="customer_orders"
            disabled={!may}
          />
        </Row>
        <Row
          icon={Truck}
          colour="amber"
          htmlFor="now-stock"
          label={t("stockOrders")}
          hint={ordering.stock_orders ? t("open") : t("paused")}
        >
          <LiveSwitch
            id="now-stock"
            label={t("stockOrders")}
            checked={ordering.stock_orders}
            kind="setting"
            target={{ key: "ordering" }}
            field="stock_orders"
            disabled={!may}
          />
        </Row>
        <Row
          icon={Wrench}
          colour={maintenance.on ? "brick" : "teal"}
          label={t("maintenance")}
          hint={maintenance.on ? t("maintenanceOn") : t("maintenanceOff")}
        >
          {may ? more("/admin/control#maintenance", t("change")) : null}
        </Row>
        <Row
          icon={Megaphone}
          colour="plum"
          label={t("announcement")}
          hint={<bdi>{notice ?? t("announcementOff")}</bdi>}
        >
          {may ? more("/admin/control#announcement", t("change")) : null}
        </Row>
        <Row
          icon={Truck}
          colour="ocean"
          label={t("delivery")}
          hint={
            delivery.free_above_paisa > 0
              ? t("deliveryTerms", {
                  fee: formatRs(delivery.fee_paisa),
                  free: formatRs(delivery.free_above_paisa),
                })
              : t("deliveryFee", { fee: formatRs(delivery.fee_paisa) })
          }
        >
          {hasDesk(access, "delivery") ? more("/admin/delivery", t("change")) : null}
        </Row>
      </Rows>
    </Panel>
  );
}
