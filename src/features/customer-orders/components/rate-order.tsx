"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StarPick, StarRow } from "@/components/ui/star-pick";
import { Textarea } from "@/components/ui/textarea";
import { haptic } from "@/lib/haptics";
import { rateOrder } from "../actions";

/** Five big stars and an optional comment for the dukan, once the order is delivered. */
export function RateOrder({
  orderId,
  shop,
  current,
}: {
  orderId: string;
  shop: string;
  current: { rating: number; comment: string | null } | null;
}) {
  const t = useTranslations("customerOrders.rate");
  const tErrors = useTranslations("customerOrders.errors");
  const [rating, setRating] = useState(current?.rating ?? 0);
  const [comment, setComment] = useState(current?.comment ?? "");
  const [editing, setEditing] = useState(!current);
  const [pending, startTransition] = useTransition();

  if (!editing && current) {
    return (
      <section className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
        <div>
          <p className="font-semibold text-ink">{t("thanks", { shop })}</p>
          <StarRow
            value={current.rating}
            label={t("stars", { count: current.rating })}
            className="pt-1"
          />
        </div>
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          {t("change")}
        </Button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <div>
        <h2 className="font-heading text-lg font-bold text-ink">{t("title", { shop })}</h2>
        <p className="text-sm text-muted">{t("hint")}</p>
      </div>
      <StarPick
        value={rating}
        onChange={setRating}
        label={t("title", { shop })}
        starLabel={(count) => t("stars", { count })}
      />
      {rating > 0 ? (
        <Textarea
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={1000}
          placeholder={t("commentPlaceholder")}
          aria-label={t("commentPlaceholder")}
        />
      ) : null}
      <Button
        block
        disabled={rating === 0}
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await rateOrder(orderId, rating, comment);
            if (!result.ok) {
              toast.error(tErrors(result.error));
              return;
            }
            haptic("success");
            toast.success(t("thanks", { shop }));
            setEditing(false);
          })
        }
      >
        {t("submit")}
      </Button>
    </section>
  );
}
