import { cn } from "cn";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BookUser,
  ChevronRight,
  MessageSquareShare,
  Phone,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyState } from "@/components/states/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { requireDukan } from "@/features/ordering/data";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatDate, formatTime } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { formatPkMobile } from "@/lib/phone";
import { AddCustomerButton } from "./components/add-customer";
import { EntryButtons, RemoveEntryButton } from "./components/entry-sheet";
import { getKhataBook, getKhataCustomer } from "./data";
import type { KhataCustomerRow } from "./schemas";

function BookSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5" aria-hidden>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-36 w-full rounded-[22px]" />
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-18 w-full rounded-lg" />
      ))}
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

/** Totals in the khata's two colours: green to get back, red the dukan owes. */
export async function KhataTotals({ toGet, toGive }: { toGet: number; toGive: number }) {
  const t = await getTranslations("udhaar");
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-2xl bg-on-forest/12 p-3.5">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-on-forest/80">
          <ArrowDownLeft aria-hidden className="size-4 text-mint" />
          {t("toGet")}
        </p>
        <p className="num mt-0.5 font-heading text-2xl font-extrabold text-mint">
          {formatRs(toGet)}
        </p>
      </div>
      <div className="rounded-2xl bg-on-forest/12 p-3.5">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-on-forest/80">
          <ArrowUpRight aria-hidden className="size-4 text-awning" />
          {t("toGive")}
        </p>
        <p className="num mt-0.5 font-heading text-2xl font-extrabold text-awning">
          {formatRs(toGive)}
        </p>
      </div>
    </div>
  );
}

function BalanceText({ paisa, className }: { paisa: number; className?: string }) {
  return (
    <span
      className={cn(
        "num font-heading font-extrabold",
        paisa > 0 ? "text-danger-ink" : paisa < 0 ? "text-primary-strong" : "text-muted",
        className,
      )}
    >
      {formatRs(Math.abs(paisa))}
    </span>
  );
}

export async function CustomerRow({ customer }: { customer: KhataCustomerRow }) {
  const t = await getTranslations("udhaar");
  return (
    <Link
      href={`/dukan/udhaar/${customer.id}`}
      className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-subtle"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft font-heading text-sm font-bold text-primary-strong">
        {initials(customer.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{customer.name}</span>
        <span className="num block truncate text-sm text-muted">
          {customer.last_entry_at
            ? t("lastEntry", { date: formatDate(customer.last_entry_at) })
            : t("noEntries")}
        </span>
      </span>
      <span className="text-end">
        <BalanceText paisa={customer.balance_paisa} className="block text-base" />
        <span className="block text-xs font-semibold text-muted">
          {customer.balance_paisa > 0
            ? t("willGet")
            : customer.balance_paisa < 0
              ? t("willGive")
              : t("settled")}
        </span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
    </Link>
  );
}

async function BookContent() {
  await connection();
  const { shopId } = await requireDukan("/dukan/udhaar");
  const [t, book] = await Promise.all([getTranslations("udhaar"), getKhataBook(shopId)]);
  if (!book) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <EmptyState icon={BookUser} title={t("noAccess")} />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5">
      <header>
        <h1 className="font-heading text-2xl font-extrabold text-ink lg:text-3xl">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      </header>
      <section className="sheen flex flex-col gap-4 overflow-hidden rounded-[22px] bg-forest p-4 text-on-forest shadow-raised inset-shadow-edge">
        <KhataTotals toGet={book.to_get_paisa} toGive={book.to_give_paisa} />
        <p className="num text-sm text-on-forest/80">
          {t("customersCount", { count: book.customers.length })}
        </p>
      </section>
      <AddCustomerButton block />
      {book.customers.length === 0 ? (
        <EmptyState icon={BookUser} title={t("empty")} description={t("emptyHint")} />
      ) : (
        <ul className="divide-y divide-border/70 overflow-hidden rounded-[18px] border border-border/60 bg-surface shadow-card">
          {book.customers.map((customer) => (
            <li key={customer.id}>
              <CustomerRow customer={customer} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The udhaar book: what customers owe, who owes most first, and "Add customer". */
export function UdhaarBookPage() {
  return (
    <Suspense fallback={<BookSkeleton />}>
      <BookContent />
    </Suspense>
  );
}

async function CustomerContent({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  await requireDukan("/dukan/udhaar");
  const { id } = await params;
  const [t, khata] = await Promise.all([getTranslations("udhaar"), getKhataCustomer(id)]);
  if (!khata) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <EmptyState icon={BookUser} title={t("notFound")} />
      </div>
    );
  }
  const { customer, entries, shop } = khata;
  const tel = telHref(customer.phone);
  const reminder =
    customer.balance_paisa > 0
      ? whatsappHref(
          customer.phone,
          t("reminderText", {
            name: customer.name,
            shop: shop.name,
            amount: formatRs(customer.balance_paisa),
          }),
        )
      : whatsappHref(customer.phone);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pt-5 pb-40">
      <header className="flex items-center gap-3">
        <Link
          href="/dukan/udhaar"
          aria-label={t("back")}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card"
        >
          <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading text-xl font-extrabold text-ink">{customer.name}</h1>
          {customer.phone ? (
            <p className="num text-sm text-muted" dir="ltr">
              {formatPkMobile(customer.phone)}
            </p>
          ) : null}
        </div>
        {tel ? (
          <a
            href={tel}
            aria-label={t("call", { name: customer.name })}
            className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
          >
            <Phone aria-hidden className="size-5" />
          </a>
        ) : null}
      </header>

      <section
        className={cn(
          "flex flex-col gap-3 rounded-[22px] p-4 shadow-raised",
          customer.balance_paisa > 0 ? "bg-danger-soft" : "bg-primary-soft",
        )}
      >
        <p className="text-sm font-semibold text-ink">
          {customer.balance_paisa > 0
            ? t("owesYou")
            : customer.balance_paisa < 0
              ? t("youOwe")
              : t("allSettled")}
        </p>
        <BalanceText paisa={customer.balance_paisa} className="text-4xl" />
        {reminder && customer.balance_paisa > 0 ? (
          <a
            href={reminder}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 w-fit items-center gap-2 rounded-full bg-surface px-4 text-sm font-semibold text-ink shadow-card"
          >
            <MessageSquareShare aria-hidden className="size-5 text-primary-strong" />
            {t("remind")}
          </a>
        ) : null}
      </section>

      <section className="flex flex-col gap-2">
        <div className="grid grid-cols-[1fr_auto_auto] gap-3 px-1 text-xs font-bold tracking-wide text-muted uppercase">
          <span>{t("entries")}</span>
          <span className="w-20 text-end">{t("gaveShort")}</span>
          <span className="w-20 text-end">{t("gotShort")}</span>
        </div>
        {entries.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-muted">
            {t("firstEntry")}
          </p>
        ) : (
          <ul className="divide-y divide-border/70 overflow-hidden rounded-[18px] border border-border/60 bg-surface shadow-card">
            {entries.map((entry) => {
              const removed = entry.deleted_at !== null;
              return (
                <li
                  key={entry.id}
                  className={cn(
                    "grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-3",
                    removed && "opacity-55",
                  )}
                >
                  <span className="min-w-0">
                    <span className="num block text-sm font-semibold text-ink">
                      {formatDate(entry.created_at)} · {formatTime(entry.created_at)}
                    </span>
                    {entry.note ? (
                      <span className="block truncate text-sm text-muted">{entry.note}</span>
                    ) : null}
                    <span className="num block text-xs text-muted">
                      {removed
                        ? t("removedLine")
                        : t("balanceAfter", { amount: formatRs(Math.abs(entry.running_paisa)) })}
                    </span>
                    {removed ? null : <RemoveEntryButton entryId={entry.id} />}
                  </span>
                  <span
                    className={cn(
                      "num w-20 text-end font-heading font-bold text-danger-ink",
                      removed && "line-through",
                    )}
                  >
                    {entry.kind === "gave" ? formatRs(entry.amount_paisa) : ""}
                  </span>
                  <span
                    className={cn(
                      "num w-20 text-end font-heading font-bold text-primary-strong",
                      removed && "line-through",
                    )}
                  >
                    {entry.kind === "got" ? formatRs(entry.amount_paisa) : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-[calc(var(--bottom-nav-space,0px)+12px)] z-30 px-4 lg:bottom-6">
        <div className="mx-auto max-w-2xl rounded-[22px] bg-surface/95 p-3 shadow-float backdrop-blur">
          <EntryButtons customerId={customer.id} name={customer.name} />
        </div>
      </div>
    </div>
  );
}

/** One customer's khata: balance, WhatsApp reminder, every line, and Diye / Liye. */
export function UdhaarCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<BookSkeleton />}>
      <CustomerContent params={params} />
    </Suspense>
  );
}
