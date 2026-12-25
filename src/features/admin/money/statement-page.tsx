import { cn } from "cn";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { businessDay } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getSupportContact } from "@/lib/platform/contact";
import { getAdminAccess, hasDesk } from "../access";
import { hrefWith, idOf, type SearchParams } from "../core/params";
import { dayText, periodOf, periodQuery } from "../core/period";
import { getShop } from "../shops/data";
import { DownloadButton } from "../ui/download-button";
import { PrintButton } from "../ui/file-buttons";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { PeriodPick } from "../ui/period-pick";
import { PhoneText } from "../ui/phone-text";
import { getBookSince } from "./data";
import { LineNotes, notesOf } from "./lines";
import { statementOf } from "./statement";

type PageParams = Promise<{ id: string }>;

/** A dukan's account on one sheet of paper, to print, save as a PDF or send. */
export function StatementPage(props: { params: PageParams; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Statement {...props} />
    </Suspense>
  );
}

async function Statement({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const access = await getAdminAccess(`/admin/shops/${id}/statement`);
  if (!hasDesk(access, "money")) return <NotYourDesk />;
  if (!idOf(id)) notFound();
  const query = await searchParams;
  const today = businessDay();
  const period = periodOf(query, today);
  const shop = await getShop(id);
  if (!shop) notFound();
  const [t, book, support] = await Promise.all([
    getTranslations("admin"),
    getBookSince(id, period.from),
    getSupportContact(),
  ]);
  const { opening, closing, lines, sums } = statementOf(book.rows, book.balance_paisa, period);
  const path = `/admin/shops/${id}/statement`;
  const signed = (paisa: number) =>
    paisa === 0 ? formatRs(0) : `${paisa > 0 ? "+" : "−"} ${formatRs(Math.abs(paisa))}`;
  const facts = [
    { label: t("money.statement.opening"), value: opening, plain: true },
    { label: t("money.lines.commission"), value: sums.commission },
    { label: t("money.lines.coupon"), value: sums.coupon },
    { label: t("money.lines.rider"), value: sums.rider },
    { label: t("money.lines.payment"), value: sums.payment },
    { label: t("money.lines.payout"), value: sums.payout },
    { label: t("money.lines.adjustment"), value: sums.adjustment },
  ].filter((fact) => fact.plain || fact.value !== 0);

  return (
    <AdminPage
      back={{ href: `/admin/shops/${id}?tab=money`, label: shop.name }}
      title={t("money.statement.title")}
      hint={t("money.statement.hint")}
      actions={
        <>
          <PrintButton />
          <DownloadButton
            href={hrefWith("/admin/export/dues", {}, { shop: id, ...periodQuery(period) })}
          />
        </>
      }
      printsItself
    >
      <PeriodPick t={t} path={path} params={query} period={period} today={today} />
      <article
        data-paper
        className="solid mx-auto w-full max-w-3xl rounded-xl border border-border bg-surface p-5 text-ink shadow-card sm:p-8"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
          <Logo className="h-9" />
          <div className="sm:text-end">
            <h2 className="font-heading text-xl font-bold">{t("money.statement.title")}</h2>
            <p className="num text-sm text-muted">
              <bdi dir="ltr">{`${dayText(period.from)} – ${dayText(period.to)}`}</bdi>
            </p>
          </div>
        </header>
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 py-5">
          <div className="min-w-0">
            <p className="text-sm text-muted">{t("money.statement.for")}</p>
            <p className="text-lg font-semibold">
              <bdi>{shop.name}</bdi>
            </p>
            {shop.address_line ? (
              <p className="text-sm text-muted">
                <bdi>{shop.address_line}</bdi>
              </p>
            ) : null}
            {shop.phone ? (
              <p className="num text-sm text-muted">
                <PhoneText phone={shop.phone} />
              </p>
            ) : null}
          </div>
          <dl className="grid min-w-56 grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-base">
            {facts.map((fact) => (
              <div key={fact.label} className="contents">
                <dt className="text-muted">{fact.label}</dt>
                <dd className="num text-end font-semibold">
                  <bdi dir="ltr">{fact.plain ? standing(fact.value) : signed(fact.value)}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </div>
        {lines.length === 0 ? (
          <p className="border-t border-border py-8 text-center text-base text-muted">
            {t("money.statement.empty")}
          </p>
        ) : (
          <table className="w-full border-t border-border text-sm sm:text-base">
            <thead>
              <tr className="border-b border-border text-sm text-muted">
                <th scope="col" className="py-2 pe-3 text-start font-semibold max-sm:hidden">
                  {t("money.statement.day")}
                </th>
                <th scope="col" className="py-2 pe-3 text-start font-semibold">
                  {t("money.statement.what")}
                </th>
                <th scope="col" className="py-2 pe-3 text-end font-semibold">
                  {t("money.statement.amount")}
                </th>
                <th scope="col" className="py-2 text-end font-semibold">
                  {t("money.statement.balance")}
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b border-border/60">
                  <td className="num py-2 pe-3 align-top text-muted max-sm:hidden">
                    {dayText(line.happened_on)}
                  </td>
                  <td className="py-2 pe-3 align-top">
                    {/* No room for a column of days on a phone. */}
                    <span className="num block text-muted sm:hidden">
                      {dayText(line.happened_on)}
                    </span>
                    <span className="font-semibold">{t(`money.lines.${line.kind}`)}</span>
                    {line.order_number ? (
                      <>
                        {" · "}
                        <bdi className="num">{line.order_number}</bdi>
                      </>
                    ) : null}
                    <LineNotes notes={notesOf(t, line)} className="text-muted" />
                  </td>
                  <td className="num py-2 pe-3 text-end align-top whitespace-nowrap">
                    <bdi dir="ltr">{signed(line.amount_paisa)}</bdi>
                  </td>
                  <td className="num py-2 text-end align-top whitespace-nowrap">
                    <bdi dir="ltr">{standing(line.balance)}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div
          className={cn(
            "mt-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-lg px-4 py-3",
            closing > 0 ? "bg-awning-soft text-awning-ink" : "bg-primary-soft text-primary-strong",
          )}
        >
          <p className="text-base font-semibold">
            {closing > 0
              ? t("money.statement.theyOwe", { name: shop.name })
              : closing < 0
                ? t("money.statement.weOwe", { name: shop.name })
                : t("money.clear")}
          </p>
          <p className="num font-heading text-2xl font-bold">{formatRs(Math.abs(closing))}</p>
        </div>
        <p className="mt-4 text-sm text-muted">{t("money.statement.legend")}</p>
        <p className="num text-sm text-muted">
          {t("money.statement.made", { day: dayText(today) })}
          {support.whatsapp ? (
            <>
              {" · "}
              {t("money.statement.questions")} <PhoneText phone={support.whatsapp} />
            </>
          ) : null}
        </p>
      </article>
    </AdminPage>
  );
}

/** A balance on paper: a minus means TezDukan owes the dukan. */
const standing = (paisa: number) => (paisa < 0 ? `− ${formatRs(-paisa)}` : formatRs(paisa));
