"use client";

import { cn } from "cn";
import type { VariantProps } from "class-variance-authority";
import { Bike, ChevronRight, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Link } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import type { AdminErrorKey } from "../core/types";
import { NothingHere } from "../ui/list";
import { freeRiders, giveOrder } from "./actions";
import type { FreeRider } from "./schemas";

type Look = VariantProps<typeof buttonVariants>;
type Order = { id: string; number: string; shop: string };

/** Picks the rider for one order: the nearest free one stands on top. */
export function GiveSheet({
  order,
  current = null,
  hasJob = false,
  children,
  variant = "secondary",
  size = "sm",
  className,
}: {
  order: Order;
  /** The rider who has it now. */
  current?: string | null;
  /** A rider was asked for, so it can also go back to the dukan. */
  hasJob?: boolean;
  children: ReactNode;
  variant?: Look["variant"];
  size?: Look["size"];
  className?: string;
}) {
  const t = useTranslations("admin.riders");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("give.title")}</SheetTitle>
            <p className="flex min-w-0 gap-1 text-sm text-muted">
              <bdi className="num shrink-0">{order.number}</bdi>
              <span className="shrink-0">·</span>
              <span dir="auto" className="min-w-0 truncate match-parent">
                {order.shop}
              </span>
            </p>
          </SheetHeader>
          <Choices order={order} current={current} hasJob={hasJob} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function Choices({
  order,
  current,
  hasJob,
  onDone,
}: {
  order: Order;
  current: string | null;
  hasJob: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("admin");
  const [riders, setRiders] = useState<FreeRider[] | AdminErrorKey | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void freeRiders(order.id)
      .catch(() => null)
      .then((answer) => {
        if (!gone) setRiders(answer?.ok ? answer.riders : (answer?.error ?? "generic"));
      });
    return () => {
      gone = true;
    };
  }, [order.id]);

  const give = async (rider: FreeRider | null) => {
    setPending(rider?.id ?? "none");
    const answer = await giveOrder(order.id, rider?.id ?? null).catch(() => null);
    setPending(null);
    if (!answer?.ok) {
      toast.error(t(`errors.${answer?.error ?? "generic"}`));
      return;
    }
    haptic("success");
    toast.success(rider ? t("riders.give.done", { name: rider.name }) : t("riders.give.back"));
    onDone();
  };

  return (
    <SheetBody className="flex flex-col gap-4">
      {riders === null ? (
        <div className="flex flex-col gap-2" aria-hidden>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : typeof riders === "string" ? (
        <p className="rounded-lg bg-danger-soft px-4 py-3 text-base text-danger-ink">
          {t(`errors.${riders}`)}
        </p>
      ) : riders.length === 0 ? (
        <NothingHere
          icon={Bike}
          title={t("riders.none")}
          hint={t("riders.noneHint")}
          action={
            <Button asChild variant="secondary">
              <Link href="/admin/riders?tab=riders">{t("riders.open")}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
          {riders.map((rider) => (
            <li key={rider.id}>
              <button
                type="button"
                disabled={pending !== null || !rider.signed_up || rider.id === current}
                onClick={() => void give(rider)}
                className={cn(
                  "flex min-h-18 w-full items-center gap-3 bg-surface px-4 py-3 text-start transition-colors outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none",
                  (!rider.signed_up || (pending !== null && pending !== rider.id)) && "opacity-55",
                )}
              >
                <Avatar className="size-10">
                  <AvatarFallback name={rider.name} />
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span
                    dir="auto"
                    className="block truncate match-parent text-base font-semibold text-ink"
                  >
                    {rider.name}
                  </span>
                  <span className="num block text-sm text-pretty text-muted">
                    {[
                      rider.away_m === null || !rider.on_duty
                        ? null
                        : t("riders.away", { km: (rider.away_m / 1000).toFixed(1) }),
                      rider.on_duty ? t("riders.jobs", { count: rider.jobs }) : null,
                      rider.cash_paisa > 0
                        ? t("riders.holds", { amount: formatRs(rider.cash_paisa) })
                        : null,
                      rider.refused ? t("riders.saidNo") : null,
                      rider.signed_up ? null : t("riders.state.waiting"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {rider.id === current ? (
                  <StatusBadge tone="success">{t("riders.give.has")}</StatusBadge>
                ) : (
                  <>
                    <StatusBadge tone={rider.on_duty ? "success" : "neutral"}>
                      {rider.on_duty ? t("riders.state.on") : t("riders.state.off")}
                    </StatusBadge>
                    <ChevronRight
                      aria-hidden
                      className="size-5 text-muted rtl:-scale-x-100"
                      strokeWidth={1.75}
                    />
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasJob ? <BackToDukan pending={pending === "none"} onGo={() => void give(null)} /> : null}
    </SheetBody>
  );
}

/** Nobody of ours goes: the dukan brings it itself, and is told so. */
function BackToDukan({ pending, onGo }: { pending: boolean; onGo: () => void }) {
  const t = useTranslations("admin.riders.give");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-subtle p-4">
      <p className="min-w-0 flex-1 basis-52 text-sm text-pretty text-muted">{t("dukanHint")}</p>
      <Button variant="secondary" loading={pending} onClick={onGo}>
        <Store aria-hidden strokeWidth={1.75} />
        {t("dukan")}
      </Button>
    </div>
  );
}
