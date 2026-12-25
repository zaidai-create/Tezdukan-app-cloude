import { cn } from "cn";
import { MessageSquareText, Reply, ShoppingBag, Star, X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { getAdminAccess, hasDesk } from "../access";
import { first, hrefWith, idOf, oneOf, pageOf, type SearchParams } from "../core/params";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { NothingHere, Pager } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { SearchField } from "../ui/search-field";
import { Segments } from "../ui/segments";
import { type AdminReview, getReviews, REVIEWS_PER_PAGE, reviewViews } from "./data";

const path = "/admin/reviews";

/** What people wrote about dukans and distributors, and whether others can read it. */
export function ReviewsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={8} />}>
      <Reviews searchParams={searchParams} />
    </Suspense>
  );
}

async function Reviews({ searchParams }: { searchParams: SearchParams }) {
  const access = await getAdminAccess(path);
  if (!hasDesk(access, "growth", "support", "people")) return <NotYourDesk />;
  const [t, params] = await Promise.all([getTranslations("admin"), searchParams]);
  const view = oneOf(reviewViews, params.view);
  const page = pageOf(params.page);
  const query = first(params.q)?.trim() || undefined;
  const shop = idOf(first(params.shop)) ?? undefined;
  const { counts, average, total, rows } = await getReviews({ query, view, shop }, page);
  const filtered = Boolean(query || shop || view !== "all");
  const mayHide = hasDesk(access, "growth");

  return (
    <AdminPage
      title={t("reviews.title")}
      hint={t("reviews.hint")}
      actions={
        average === null ? null : (
          <p className="flex items-center gap-2">
            <Star aria-hidden className="size-7 fill-awning text-awning" strokeWidth={1.75} />
            <span className="num font-heading text-3xl font-bold text-ink">
              {average.toFixed(1)}
            </span>
            <span className="text-sm text-muted">{t("reviews.average")}</span>
          </p>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <SearchField label={t("reviews.search")} placeholder={t("reviews.search")} />
        <div className="flex flex-wrap items-center gap-2">
          <Segments
            label={t("catalog.viewsLabel")}
            items={reviewViews.map((item) => ({
              href: hrefWith(path, params, { view: item === "all" ? null : item, page: null }),
              label: t(`reviews.views.${item}`),
              active: item === view,
              count: counts[item] ?? 0,
            }))}
          />
          {shop ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={hrefWith(path, params, { shop: null, page: null })}>
                <bdi>{rows[0]?.target ?? t("list.dukan")}</bdi>
                <X aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("reviews.everyDukan")}</span>
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={MessageSquareText}
            title={filtered ? t("reviews.noMatch") : t("reviews.empty")}
            hint={filtered ? t("shops.noMatchHint") : t("reviews.emptyHint")}
          />
        </div>
      ) : (
        <div className="glass-panel overflow-hidden rounded-xl">
          <ul aria-label={t("reviews.title")} className="flex flex-col divide-y divide-glass-line">
            {rows.map((review) => (
              <ReviewRow key={review.id} t={t} review={review} mayHide={mayHide} />
            ))}
          </ul>
          <Pager path={path} params={params} page={page} size={REVIEWS_PER_PAGE} total={total} />
        </div>
      )}
    </AdminPage>
  );
}

function Stars({ t, rating }: { t: T; rating: number }) {
  return (
    <span
      role="img"
      aria-label={t("reviews.stars", { count: String(rating) })}
      className="flex gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          aria-hidden
          strokeWidth={1.75}
          className={cn(
            "size-[18px]",
            step <= rating ? "fill-awning text-awning" : "text-border-strong",
          )}
        />
      ))}
    </span>
  );
}

function ReviewRow({ t, review, mayHide }: { t: T; review: AdminReview; mayHide: boolean }) {
  const target = review.shop_id
    ? `/admin/shops/${review.shop_id}`
    : review.org_id
      ? `/admin/distributors/${review.org_id}`
      : null;
  const who = review.reviewer ?? t("reviews.someone");
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 lg:px-5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Stars t={t} rating={review.rating} />
          {target && review.target ? (
            <Link
              href={target}
              className="min-w-0 truncate text-base font-semibold text-ink underline-offset-4 hover:underline"
            >
              <bdi>{review.target}</bdi>
            </Link>
          ) : null}
          {review.is_published ? null : (
            <StatusBadge tone="neutral">{t("reviews.hidden")}</StatusBadge>
          )}
        </p>
        <p className="mt-1.5 text-base text-pretty text-ink">
          {review.comment ? (
            <bdi>{review.comment}</bdi>
          ) : (
            <span className="text-muted">{t("reviews.noWords")}</span>
          )}
        </p>
        {review.response ? (
          <p className="glass-well mt-2 flex gap-2 rounded-lg px-3 py-2 text-sm text-pretty text-ink">
            <Reply
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted rtl:-scale-x-100"
              strokeWidth={1.75}
            />
            <span>
              <span className="sr-only">{t("reviews.answer")}</span> <bdi>{review.response}</bdi>
            </span>
          </p>
        ) : null}
        <p className="mt-1.5 text-sm text-muted">
          <bdi>{who}</bdi> · <Ago value={review.created_at} />
        </p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
        {review.customer_order_id ? (
          <Button asChild variant="ghost" size="sm">
            <Link href={`/admin/orders/customer/${review.customer_order_id}`}>
              <ShoppingBag aria-hidden strokeWidth={1.75} />
              {t("reviews.order")}
            </Link>
          </Button>
        ) : (
          <span />
        )}
        <LiveSwitch
          label={t("reviews.show", { name: who })}
          checked={review.is_published}
          kind="entity"
          target={{ entity: "review", id: review.id }}
          field="is_published"
          disabled={!mayHide}
        />
      </div>
    </li>
  );
}
