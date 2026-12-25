"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, TicketPercent, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { checkCoupon, getCouponOffers } from "@/features/customer-orders/actions";
import type { CouponOffer } from "@/features/customer-orders/schemas";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { couponDiscount } from "./bill";

/**
 * "Use a coupon" on one dukan's bill: the offers this shopper can use here, or a code typed by
 * hand. The database checks everything again when the order is placed.
 */
export function CouponRow({
  shopId,
  itemTotal,
  fee,
  coupon,
  onChange,
}: {
  shopId: string;
  itemTotal: number;
  fee: number;
  coupon: CouponOffer | null;
  onChange: (coupon: CouponOffer | null) => void;
}) {
  const t = useTranslations("storefront.cart.coupon");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const nameOf = (offer: CouponOffer) =>
    (locale === "ur" || locale === "sd") && offer.title_ur ? offer.title_ur : offer.title;

  if (coupon) {
    const discount = couponDiscount(coupon, itemTotal, fee);
    return (
      <div className="flex items-center gap-3 rounded-md border border-dashed border-primary/50 bg-primary-soft px-3 py-2">
        <TicketPercent
          aria-hidden
          className="size-5 shrink-0 text-primary-strong"
          strokeWidth={1.75}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-primary-strong">
            <bdi className="tracking-wide">{coupon.code}</bdi>
          </p>
          <p className="num text-sm text-ink/80">
            {discount > 0
              ? t("applied", { amount: formatRs(discount) })
              : itemTotal < coupon.min_order_paisa
                ? t("addMore", { amount: formatRs(coupon.min_order_paisa - itemTotal) })
                : t("nothingOff")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onChange(null);
          }}
          aria-label={t("remove")}
          className="-me-2 flex size-12 shrink-0 items-center justify-center rounded-full text-primary-strong"
        >
          <X aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 items-center gap-3 rounded-md border border-dashed border-border-strong px-3 text-start transition-colors hover:bg-subtle"
      >
        <TicketPercent aria-hidden className="size-5 shrink-0 text-primary" strokeWidth={1.75} />
        <span className="flex-1 font-semibold text-ink">{t("use")}</span>
        <ChevronRight aria-hidden className="size-5 text-muted rtl:-scale-x-100" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>{t("hint")}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <CouponPicker
              shopId={shopId}
              itemTotal={itemTotal}
              nameOf={nameOf}
              onPick={(offer) => {
                haptic("success");
                onChange(offer);
                setOpen(false);
              }}
            />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}

function CouponPicker({
  shopId,
  itemTotal,
  nameOf,
  onPick,
}: {
  shopId: string;
  itemTotal: number;
  nameOf: (offer: CouponOffer) => string;
  onPick: (offer: CouponOffer) => void;
}) {
  const t = useTranslations("storefront.cart.coupon");
  const tErrors = useTranslations("customerOrders.errors");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, startChecking] = useTransition();
  const offers = useQuery({
    queryKey: ["coupons", shopId, itemTotal],
    queryFn: () => getCouponOffers(shopId, itemTotal),
  });

  const check = () =>
    startChecking(async () => {
      setError(null);
      const result = await checkCoupon(code, shopId, itemTotal);
      if (result.ok) onPick(result.data);
      else {
        haptic("warning");
        setError(tErrors(result.error));
      }
    });

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim()) check();
        }}
        className="flex flex-col gap-2"
      >
        <div className="flex gap-2">
          <Input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            dir="ltr"
            maxLength={24}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-label={t("code")}
            aria-invalid={error !== null}
            placeholder={t("code")}
            className="tracking-wide"
          />
          <Button type="submit" loading={checking} disabled={code.trim() === ""}>
            {t("apply")}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-sm font-semibold text-danger-ink">
            {error}
          </p>
        ) : null}
      </form>

      {offers.isPending ? (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton className="h-20 rounded-lg" />
          <Skeleton className="h-20 rounded-lg" />
        </div>
      ) : offers.data && offers.data.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {offers.data.map((offer) => {
            const waiting = itemTotal < offer.min_order_paisa;
            return (
              <li key={offer.code}>
                <button
                  type="button"
                  onClick={() => onPick(offer)}
                  className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-3 text-start transition-colors hover:bg-subtle"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
                    <TicketPercent aria-hidden className="size-5" strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-pretty text-ink">
                      {nameOf(offer)}
                    </span>
                    <span className="num block text-sm text-muted">
                      <bdi className="font-semibold tracking-wide text-ink">{offer.code}</bdi>
                      {waiting
                        ? ` · ${t("addMore", { amount: formatRs(offer.min_order_paisa - itemTotal) })}`
                        : offer.discount_paisa > 0
                          ? ` · ${t("saves", { amount: formatRs(offer.discount_paisa) })}`
                          : null}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-primary-strong">
                    {t("apply")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("none")}</p>
      )}
    </div>
  );
}
