import { cn } from "cn";
import { MessageSquareShare, Phone, Store } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { EmptyState } from "@/components/states/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatDate } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireDistributor } from "./data";

const retailerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  area_name: z.string().nullable(),
  orders: z.number().int(),
  last_order_at: z.string(),
  days_quiet: z.number().int(),
  value_30d_paisa: z.coerce.number().int(),
  due_paisa: z.coerce.number().int(),
});

async function getRetailers(orgId: string) {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("org_retailers", { p_org_id: orgId });
  if (error) throw new Error(error.message);
  return z.array(retailerSchema).parse(data);
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

function RetailersSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6" aria-hidden>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-28 w-full rounded-[22px]" />
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-24 w-full rounded-[18px]" />
      ))}
    </div>
  );
}

async function RetailersContent() {
  await connection();
  const { orgId } = await requireDistributor("/distributor/retailers");
  const [t, retailers] = await Promise.all([
    getTranslations("distributor.retailers"),
    getRetailers(orgId),
  ]);
  const due = retailers.reduce((sum, r) => sum + r.due_paisa, 0);
  const active = retailers.filter((r) => r.days_quiet <= 7).length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
      <header>
        <h1 className="font-heading text-2xl font-extrabold text-ink lg:text-3xl">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      </header>
      <section className="sheen grid grid-cols-3 gap-3 rounded-[22px] bg-forest p-4 text-on-forest shadow-raised inset-shadow-edge">
        <div>
          <p className="text-xs font-semibold text-on-forest/75">{t("total")}</p>
          <p className="num font-heading text-2xl font-extrabold">{retailers.length}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-on-forest/75">{t("active")}</p>
          <p className="num font-heading text-2xl font-extrabold text-mint">{active}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-on-forest/75">{t("due")}</p>
          <p className="num font-heading text-2xl font-extrabold text-awning">{formatRs(due)}</p>
        </div>
      </section>
      {retailers.length === 0 ? (
        <EmptyState icon={Store} title={t("empty")} description={t("emptyHint")} />
      ) : (
        <ul className="flex flex-col gap-3">
          {retailers.map((shop) => {
            const tel = telHref(shop.phone);
            const wa = whatsappHref(
              shop.phone,
              shop.due_paisa > 0
                ? t("dueText", { name: shop.name, amount: formatRs(shop.due_paisa) })
                : t("nudgeText", { name: shop.name }),
            );
            const quiet = shop.days_quiet > 7;
            return (
              <li
                key={shop.id}
                className="flex flex-col gap-3 rounded-[18px] border border-border/60 bg-surface p-4 shadow-card"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-aisle-ocean font-heading text-sm font-bold text-on-forest">
                    {initials(shop.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-heading font-bold text-ink">
                      {shop.name}
                    </span>
                    <span className="num block truncate text-sm text-muted">
                      {[shop.area_name, t("lastOrder", { date: formatDate(shop.last_order_at) })]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {shop.due_paisa > 0 ? (
                    <span className="text-end">
                      <span className="num block font-heading font-extrabold text-danger-ink">
                        {formatRs(shop.due_paisa)}
                      </span>
                      <span className="block text-xs font-semibold text-muted">
                        {t("dueLabel")}
                      </span>
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "num rounded-full px-2.5 py-1 text-xs font-bold",
                      quiet
                        ? "bg-awning-soft text-awning-ink"
                        : "bg-primary-soft text-primary-strong",
                    )}
                  >
                    {quiet ? t("quiet", { days: shop.days_quiet }) : t("activeBadge")}
                  </span>
                  <span className="num rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-ink">
                    {t("orders", { count: shop.orders })}
                  </span>
                  <span className="num rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-ink">
                    {t("value30", { amount: formatRs(shop.value_30d_paisa) })}
                  </span>
                  <span className="flex-1" />
                  {tel ? (
                    <a
                      href={tel}
                      aria-label={t("call", { name: shop.name })}
                      className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
                    >
                      <Phone aria-hidden className="size-5" />
                    </a>
                  ) : null}
                  {wa ? (
                    <a
                      href={wa}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("whatsapp", { name: shop.name })}
                      className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
                    >
                      <MessageSquareShare aria-hidden className="size-5" />
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Every dukan that orders from the distributor: what it owes, how active it is, call or WhatsApp. */
export function RetailersPage() {
  return (
    <Suspense fallback={<RetailersSkeleton />}>
      <RetailersContent />
    </Suspense>
  );
}
