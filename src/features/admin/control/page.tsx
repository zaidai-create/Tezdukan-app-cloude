import {
  Bot,
  ChevronDown,
  Film,
  Headset,
  House,
  KeyRound,
  Languages,
  type LucideIcon,
  Megaphone,
  Power,
  ShoppingBag,
  Smartphone,
  Store,
  Truck,
  Warehouse,
  Wrench,
  Zap,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { androidRelease } from "@/lib/app-release";
import { builtInSupport, getAndroidRelease } from "@/lib/platform/contact";
import { formatPkMobile } from "@/lib/phone";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { PlannedStrip } from "../activity/planned";
import { getFlags, getSettings } from "../settings/data";
import { DraftField, DraftProvider, DraftSwitch, DraftWords } from "../settings/draft";
import { DraftBar } from "../settings/draft-bar";
import { draftGroups, settingSpecs } from "../settings/groups";
import { PhonePreview } from "../settings/phone-preview";
import { PreviewButton } from "../settings/preview-button";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { IconTile, Panel, Rows, type TileColour } from "../ui/panel";

const groups = [
  "ordering",
  "maintenance",
  "announcement",
  "home",
  "features",
  "support",
  "android",
] as const;

/** Everything that changes the whole app at once, with a phone that shows it first. */
export function ControlPage() {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={9} />}>
      <Control />
    </Suspense>
  );
}

const Boxes = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-4 border-t border-glass-line p-4 sm:grid-cols-2 lg:p-5">
    {children}
  </div>
);

async function Control() {
  const access = await getAdminAccess("/admin/control");
  if (!hasDesk(access, "control")) return <NotYourDesk />;

  const [t, rows, flags, release] = await Promise.all([
    getTranslations("admin"),
    getSettings(),
    getFlags(),
    getAndroidRelease(),
  ]);
  const specs = settingSpecs(t, {
    support: {
      ...builtInSupport,
      whatsapp: builtInSupport.whatsapp ? formatPkMobile(builtInSupport.whatsapp) : null,
    },
    android: {
      code: androidRelease.versionCode,
      name: androidRelease.versionName,
      url: androidRelease.path,
    },
  });
  const draft = {
    ...draftGroups(groups, specs, rows),
    flags: { specs: specs.flags ?? [], value: flags, canEdit: true },
  };
  const tile = (icon: LucideIcon, colour: TileColour) => (
    <IconTile icon={icon} colour={colour} size="sm" />
  );

  return (
    <DraftProvider groups={draft}>
      <AdminPage title={t("control.title")} hint={t("control.hint")} actions={<PreviewButton />}>
        <nav aria-label={t("control.jump")} className="-mt-1 flex flex-wrap gap-2 xl:hidden">
          {groups.map((group) => (
            <a
              key={group}
              href={`#${group}`}
              className="glass-chip relative inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold text-ink after:absolute after:inset-x-0 after:-inset-y-1"
            >
              {t(`control.${group}.title`)}
            </a>
          ))}
        </nav>
        <PlannedStrip />
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Panel
              id="ordering"
              icon={ShoppingBag}
              title={t("control.ordering.title")}
              hint={t("control.ordering.hint")}
              flush
            >
              <Rows>
                <DraftSwitch
                  group="ordering"
                  field="customer_orders"
                  hintOff={t("settings.hints.ordering.customer_orders_off")}
                  tile={tile(ShoppingBag, "green")}
                />
                <DraftSwitch
                  group="ordering"
                  field="stock_orders"
                  hintOff={t("settings.hints.ordering.stock_orders_off")}
                  tile={tile(Truck, "amber")}
                />
              </Rows>
              <Boxes>
                <DraftField group="ordering" field="opens_at" />
                <DraftField group="ordering" field="closes_at" />
                <p className="-mt-2 text-sm text-muted sm:col-span-2">
                  {t("settings.hints.ordering.hours")}
                </p>
                <DraftWords group="ordering" base="message" />
              </Boxes>
            </Panel>

            <Panel
              id="maintenance"
              icon={Wrench}
              colour="teal"
              title={t("control.maintenance.title")}
              hint={t("control.maintenance.hint")}
              flush
            >
              <Rows>
                <DraftSwitch group="maintenance" field="on" danger tile={tile(Power, "brick")} />
              </Rows>
              <More
                label={t("control.maintenance.more")}
                open={rows.maintenance?.value.on === true}
              >
                <DraftField group="maintenance" field="back_at" />
                <DraftWords group="maintenance" base="message" />
              </More>
            </Panel>

            <Panel
              id="announcement"
              icon={Megaphone}
              colour="plum"
              title={t("control.announcement.title")}
              hint={t("control.announcement.hint")}
              flush
            >
              <Rows>
                <DraftSwitch group="announcement" field="on" tile={tile(Megaphone, "plum")} />
              </Rows>
              <Boxes>
                <DraftWords group="announcement" base="text" />
                <DraftField group="announcement" field="tone" />
                <DraftField group="announcement" field="audiences" />
                <DraftField group="announcement" field="link" />
                <DraftField group="announcement" field="starts_at" />
                <DraftField group="announcement" field="ends_at" />
              </Boxes>
            </Panel>

            <Panel
              id="home"
              icon={House}
              colour="green"
              title={t("control.home.title")}
              hint={t("control.home.hint")}
              flush
            >
              <div className="border-t border-glass-line [&_label:first-child]:sr-only">
                <DraftField group="home" field="sections" />
              </div>
            </Panel>

            <Panel
              id="features"
              icon={Zap}
              colour="ocean"
              title={t("control.features.title")}
              hint={t("control.features.hint")}
              flush
            >
              <Rows>
                <DraftSwitch
                  group="features"
                  field="google_sign_in"
                  tile={tile(KeyRound, "ocean")}
                />
                <DraftSwitch group="features" field="assistant" tile={tile(Bot, "green")} />
                <DraftSwitch group="features" field="launch_ad" tile={tile(Film, "plum")} />
                <DraftSwitch group="features" field="new_dukans" tile={tile(Store, "amber")} />
                <DraftSwitch
                  group="features"
                  field="new_distributors"
                  tile={tile(Warehouse, "brick")}
                />
                <DraftSwitch
                  group="flags"
                  field="auto_approve_registrations"
                  tile={tile(Zap, "teal")}
                />
                <DraftSwitch group="flags" field="sindhi_ui" tile={tile(Languages, "ocean")} />
              </Rows>
            </Panel>

            <Panel
              id="support"
              icon={Headset}
              colour="teal"
              title={t("control.support.title")}
              hint={t("control.support.hint")}
              flush
            >
              <Boxes>
                <DraftField group="support" field="whatsapp" />
                <DraftField group="support" field="phone" />
                <DraftField group="support" field="email" />
                <DraftField group="support" field="hours" />
              </Boxes>
            </Panel>

            <Panel
              id="android"
              icon={Smartphone}
              colour="amber"
              title={t("control.android.title")}
              hint={
                release.minCode
                  ? t("control.android.nowMin", {
                      name: release.name,
                      min: String(release.minCode),
                    })
                  : t("control.android.now", { name: release.name })
              }
              flush
            >
              <Boxes>
                <DraftField group="android" field="latest_code" />
                <DraftField group="android" field="latest_name" />
                <DraftField group="android" field="download_url" />
                <DraftField group="android" field="min_code" />
              </Boxes>
            </Panel>
            <RecentChanges desk="control" />
          </div>

          <aside className="sticky top-24 hidden xl:block">
            <PhonePreview />
          </aside>
        </div>
        <DraftBar />
      </AdminPage>
    </DraftProvider>
  );
}

/** Boxes that only matter now and then stay folded. */
function More({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group border-t border-glass-line">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-primary-strong lg:px-5 [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown
          aria-hidden
          className="size-5 transition-transform duration-200 group-open:rotate-180"
          strokeWidth={1.75}
        />
      </summary>
      <div className="grid grid-cols-1 gap-4 p-4 pt-1 sm:grid-cols-2 lg:px-5 lg:pb-5">
        {children}
      </div>
    </details>
  );
}
