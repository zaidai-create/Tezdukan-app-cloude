import {
  Banknote,
  Bike,
  ChevronRight,
  HandCoins,
  NotebookPen,
  PackageCheck,
  Pause,
  Pencil,
  Play,
  Timer,
  Undo2,
  Wallet,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getAdminAccess, hasDesk } from "../access";
import { RecentChanges } from "../activity/list";
import { areaOptions } from "../core/areas";
import { idOf } from "../core/params";
import { dayText } from "../core/period";
import type { T } from "../shops/fields";
import { ActionButton } from "../ui/action-button";
import { Ago } from "../ui/ago";
import { ContactLinks } from "../ui/contact";
import { EditSheet } from "../ui/edit-sheet";
import { NothingHere } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import { PhoneText } from "../ui/phone-text";
import { Stat } from "../ui/stat";
import { getRider, getRiders } from "./data";
import { riderFields } from "./fields";
import { KeepFresh } from "./keep-fresh";
import { CrossOutLine, RiderMoney } from "./money-sheet";
import { type AccountEntry, isCashKind, isMoneyKind, type OneRider } from "./schemas";
import { RiderState } from "./state";
import { jobTone } from "./status";

type PageParams = Promise<{ id: string }>;

/** One rider: what they carry, what they did, and the two accounts between them and TezDukan. */
export function RiderPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton tiles={4} rows={6} />}>
      <TheRider params={params} />
    </Suspense>
  );
}

async function TheRider({ params }: { params: PageParams }) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/riders/${id}`);
  if (!hasDesk(access, "delivery", "orders", "money")) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const [t, rider, all, areas] = await Promise.all([
    getTranslations("admin"),
    getRider(id),
    getRiders(),
    areaOptions(),
  ]);
  if (!rider) notFound();
  const mayEdit = hasDesk(access, "delivery");
  const mayPay = hasDesk(access, "delivery", "money");
  const full = all.cash_limit_paisa > 0 && rider.cash_paisa >= all.cash_limit_paisa;
  const who = {
    id: rider.id,
    name: rider.name,
    cash: rider.cash_paisa,
    owed: rider.owed_paisa,
  };

  return (
    <AdminPage
      back={{ href: "/admin/riders?tab=riders", label: t("riders.title") }}
      lead={
        <Avatar className="size-14">
          <AvatarFallback name={rider.name} className="text-lg" />
        </Avatar>
      }
      title={<bdi>{rider.name}</bdi>}
      hint={
        <>
          <PhoneText phone={rider.phone} />
          {` · ${t(`options.vehicle.${rider.vehicle}`)}`}
          {rider.plate ? (
            <>
              {" · "}
              <bdi className="num">{rider.plate}</bdi>
            </>
          ) : null}
          {rider.area ? ` · ${rider.area}` : null}
        </>
      }
      tags={<RiderState t={t} rider={rider} />}
      actions={mayEdit ? <Edit t={t} rider={rider} areas={areas} /> : null}
    >
      <KeepFresh seconds={30} />
      <ContactLinks
        phone={rider.phone}
        lat={rider.on_duty ? rider.lat : null}
        lng={rider.on_duty ? rider.lng : null}
        className="px-1"
      />
      {rider.note ? (
        <p dir="auto" className="px-1 text-base text-pretty text-muted">
          {rider.note}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat
          label={t("riders.columns.cash")}
          icon={Banknote}
          colour={full ? "brick" : "amber"}
          value={formatRs(rider.cash_paisa)}
        >
          {full ? (
            <span className="text-sm text-pretty text-danger-ink">{t("riders.tooMuchCash")}</span>
          ) : null}
        </Stat>
        <Stat
          label={t("riders.columns.owed")}
          icon={Wallet}
          colour="green"
          value={formatRs(rider.owed_paisa)}
        />
        <Stat
          label={t("riders.stats.month")}
          icon={PackageCheck}
          colour="ocean"
          value={formatNumber(rider.month.done)}
        />
        <Stat
          label={t("riders.stats.time")}
          icon={Timer}
          colour="teal"
          value={
            rider.month.minutes === null ? "–" : t("riders.minutes", { count: rider.month.minutes })
          }
        >
          {rider.refused > 0 ? (
            <span className="text-sm text-muted">
              {t("riders.refused", { count: rider.refused })}
            </span>
          ) : null}
        </Stat>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel
          icon={HandCoins}
          colour="amber"
          title={t("riders.account")}
          hint={t("riders.accountHint")}
          flush
        >
          {mayPay ? (
            <div className="flex flex-wrap gap-2 px-4 pb-4 *:grow lg:px-5">
              <RiderMoney
                rider={who}
                kind="handed"
                variant={rider.cash_paisa > 0 ? "primary" : "secondary"}
              >
                <Banknote aria-hidden strokeWidth={1.75} />
                {t("riders.money.take")}
              </RiderMoney>
              <RiderMoney rider={who} kind="paid">
                <Wallet aria-hidden strokeWidth={1.75} />
                {t("riders.money.pay")}
              </RiderMoney>
              <RiderMoney rider={who} kind="cash_fix" variant="ghost">
                <NotebookPen aria-hidden strokeWidth={1.75} />
                {t("riders.money.fix")}
              </RiderMoney>
            </div>
          ) : null}
          <Account t={t} entries={rider.entries} mayPay={mayPay} />
        </Panel>
        <Panel icon={Bike} colour="ocean" title={t("riders.jobsTitle")} flush>
          <Jobs t={t} rider={rider} />
        </Panel>
      </div>
      <RecentChanges entityId={rider.id} />
    </AdminPage>
  );
}

function Edit({
  t,
  rider,
  areas,
}: {
  t: T;
  rider: OneRider;
  areas: Awaited<ReturnType<typeof areaOptions>>;
}) {
  const target = { entity: "rider", id: rider.id };
  return (
    <>
      {rider.is_active ? (
        <ActionButton
          size="md"
          variant="danger-soft"
          change={{ kind: "entity", target, patch: { is_active: false } }}
          ask={{
            title: t("riders.stopTitle", { name: rider.name }),
            body: t("riders.stopBody"),
            confirm: t("riders.stop"),
            danger: true,
          }}
          done={t("riders.stopped")}
        >
          <Pause aria-hidden strokeWidth={1.75} />
          {t("riders.stop")}
        </ActionButton>
      ) : (
        <ActionButton
          size="md"
          variant="secondary"
          change={{ kind: "entity", target, patch: { is_active: true } }}
          done={t("riders.started")}
        >
          <Play aria-hidden strokeWidth={1.75} />
          {t("riders.start")}
        </ActionButton>
      )}
      <EditSheet
        entity="rider"
        id={rider.id}
        title={t("riders.edit")}
        groups={riderFields(t, areas)}
        values={rider}
        later={false}
        variant="primary"
        size="md"
      >
        <Pencil aria-hidden strokeWidth={1.75} />
        {t("riders.edit")}
      </EditSheet>
    </>
  );
}

const lineIcons = {
  took: Banknote,
  handed: Undo2,
  cash_fix: NotebookPen,
  earned: PackageCheck,
  paid: Wallet,
  pay_fix: NotebookPen,
} as const;

/** Both accounts in one list; each line says which of the two it moves. */
function Account({ t, entries, mayPay }: { t: T; entries: AccountEntry[]; mayPay: boolean }) {
  if (entries.length === 0) {
    return (
      <NothingHere
        icon={HandCoins}
        title={t("riders.noAccount")}
        hint={t("riders.noAccountHint")}
        className="py-8"
      />
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
      {entries.map((entry) => {
        const Icon = lineIcons[entry.kind];
        const amount = formatRs(Math.abs(entry.amount_paisa));
        return (
          <li key={entry.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5 lg:px-5">
            <span className="glass-well flex size-9 shrink-0 items-center justify-center rounded-full text-muted">
              <Icon aria-hidden className="size-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={
                  entry.voided
                    ? "text-base font-semibold text-muted line-through"
                    : "text-base font-semibold text-ink"
                }
              >
                {t(`riders.lines.${entry.kind}`)}
                {entry.number ? (
                  <bdi className="num font-normal text-muted">{` · ${entry.number}`}</bdi>
                ) : null}
              </p>
              <p className="num text-sm break-words text-muted">
                {dayText(entry.on)}
                {isMoneyKind(entry.kind) && entry.by ? ` · \u2068${entry.by}\u2069` : null}
                {entry.note ? ` · \u2068${entry.note}\u2069` : null}
                {entry.voided ? ` · ${t("money.lines.crossedOut")}` : null}
              </p>
            </div>
            <div className="shrink-0 text-end">
              <p
                className={
                  entry.voided
                    ? "num text-base text-muted line-through"
                    : "num text-base font-semibold text-ink"
                }
              >
                <bdi dir="ltr">{`${entry.amount_paisa > 0 ? "+" : "−"} ${amount}`}</bdi>
              </p>
              <p className="text-sm text-muted">
                {isCashKind(entry.kind) ? t("riders.cashWord") : t("riders.payWord")}
              </p>
            </div>
            {mayPay && isMoneyKind(entry.kind) && !entry.voided ? (
              <CrossOutLine id={entry.id} amount={amount} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Jobs({ t, rider }: { t: T; rider: OneRider }) {
  if (rider.list.length === 0) {
    return <NothingHere icon={Bike} title={t("riders.noDone")} className="py-8" />;
  }
  return (
    <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
      {rider.list.map((job) => (
        <li key={job.order_id}>
          <Link
            href={`/admin/orders/customer/${job.order_id}`}
            className="flex min-h-16 items-center gap-3 px-4 py-2.5 outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:px-5"
          >
            <span className="min-w-0 flex-1">
              <span
                dir="auto"
                className="block truncate match-parent text-base font-semibold text-ink"
              >
                {job.shop.name}
              </span>
              <span className="num block truncate text-sm text-muted">
                <bdi>{job.number}</bdi>
                {" · "}
                {job.done_at ? formatDateTime(job.done_at) : <Ago value={job.asked_at} />}
              </span>
            </span>
            <StatusBadge tone={jobTone[job.status]}>{t(`riders.job.${job.status}`)}</StatusBadge>
            <ChevronRight
              aria-hidden
              className="size-5 text-muted rtl:-scale-x-100"
              strokeWidth={1.75}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
