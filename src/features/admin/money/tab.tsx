import { cn } from "cn";
import {
  BookOpenText,
  MessageSquareShare,
  NotebookPen,
  NotebookText,
  Percent,
  ReceiptText,
} from "lucide-react";
import type { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { whatsappHref } from "@/lib/contact";
import { businessDay } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { normalizePkMobile } from "@/lib/phone";
import { pageOf, type Params } from "../core/params";
import { NothingHere, Pager } from "../ui/list";
import { Panel, Row, Rows } from "../ui/panel";
import { balanceTone, balanceWord } from "./balance";
import { getBook, LINES_PER_PAGE } from "./data";
import { EntrySheet } from "./entry-sheet";
import { BookLines } from "./lines";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** A dukan's account with TezDukan, on its own page: what stands open, and every line of it. */
export async function MoneyTab({
  t,
  shopId,
  params,
  path,
}: {
  t: T;
  shopId: string;
  params: Params;
  path: string;
}) {
  const page = pageOf(params.page);
  const { shop, rate_bps: rate, balance_paisa: balance, total, rows } = await getBook(shopId, page);
  const mobile = shop.whatsapp || (shop.phone && normalizePkMobile(shop.phone) ? shop.phone : null);
  const reminder = whatsappHref(
    mobile,
    balance > 0
      ? t("money.reminder.owes", { name: shop.name, amount: formatRs(balance) })
      : balance < 0
        ? t("money.reminder.owed", { name: shop.name, amount: formatRs(-balance) })
        : t("money.reminder.clear", { name: shop.name }),
  );
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Panel
        icon={NotebookText}
        colour="amber"
        title={t("money.book")}
        hint={t("money.bookHint")}
        flush
        className="max-lg:order-2"
      >
        {rows.length === 0 ? (
          <NothingHere
            icon={ReceiptText}
            title={t("money.empty")}
            hint={rate === 0 ? t("money.emptyNoRate") : t("money.emptyHint")}
          />
        ) : (
          <>
            <BookLines t={t} rows={rows} />
            <Pager path={path} params={params} page={page} size={LINES_PER_PAGE} total={total} />
          </>
        )}
      </Panel>
      <Panel flush>
        <div className="p-4 lg:p-5">
          <p className="text-base font-semibold text-muted">{balanceWord(t, balance)}</p>
          <p
            className={cn(
              "num font-heading text-4xl font-bold ltr:tracking-tight",
              balanceTone(balance),
            )}
          >
            {formatRs(Math.abs(balance))}
          </p>
          <div className="mt-4 flex flex-wrap gap-2 *:grow">
            <EntrySheet
              shop={{ id: shopId, name: shop.name, balance }}
              today={businessDay()}
              kind={balance < 0 ? "payout" : "payment"}
              variant="primary"
              size="md"
            >
              <NotebookPen aria-hidden strokeWidth={1.75} />
              {t("money.write")}
            </EntrySheet>
            <Button asChild variant="secondary">
              <Link href={`${path}/statement`}>
                <BookOpenText aria-hidden strokeWidth={1.75} />
                {t("money.statement.open")}
              </Link>
            </Button>
            {reminder ? (
              <Button asChild variant="secondary">
                <a href={reminder} target="_blank" rel="noopener noreferrer">
                  <MessageSquareShare aria-hidden strokeWidth={1.75} />
                  {balance > 0 ? t("money.remind") : t("money.tell")}
                </a>
              </Button>
            ) : null}
          </div>
        </div>
        <Rows>
          <Row icon={Percent} colour="green" label={t("fields.commission_bps")}>
            <span className="num font-heading text-xl font-bold text-ink">
              {t("describe.percent", { value: rate / 100 })}
            </span>
          </Row>
        </Rows>
      </Panel>
    </div>
  );
}
