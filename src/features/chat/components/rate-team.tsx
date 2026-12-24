"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StarPick, StarRow } from "@/components/ui/star-pick";
import { Textarea } from "@/components/ui/textarea";
import { haptic } from "@/lib/haptics";
import { rateSupport } from "../actions";

/** Stars for the team under a finished support chat, with a word on what could be better. */
export function RateTeam({
  conversationId,
  current,
}: {
  conversationId: string;
  current: { stars: number | null; said: string | null };
}) {
  const t = useTranslations("chat.rate");
  const [stars, setStars] = useState(current.stars ?? 0);
  const [said, setSaid] = useState(current.said ?? "");
  const [asking, setAsking] = useState(current.stars === null);
  const [pending, setPending] = useState(false);
  const starLabel = (count: number) => t("stars", { count });

  const send = async () => {
    setPending(true);
    const result = await rateSupport({ conversationId, stars, said }).catch(() => null);
    setPending(false);
    if (!result?.ok) {
      haptic("warning");
      toast.error(t("failed"));
      return;
    }
    haptic("success");
    setAsking(false);
  };

  if (!asking) {
    return (
      <section
        role="status"
        className="mx-auto my-2 flex w-full max-w-sm items-center justify-between gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card"
      >
        <div>
          <p className="font-semibold text-ink">{t("thanks")}</p>
          <StarRow value={stars} label={starLabel(stars)} className="pt-1" />
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
          {t("change")}
        </Button>
      </section>
    );
  }

  return (
    <section className="mx-auto my-2 flex w-full max-w-sm flex-col gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card">
      <h2 className="text-center font-heading text-lg font-bold text-ink">{t("title")}</h2>
      <StarPick value={stars} onChange={setStars} label={t("title")} starLabel={starLabel} />
      {stars > 0 ? (
        <>
          <Textarea
            value={said}
            onChange={(event) => setSaid(event.target.value)}
            maxLength={500}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            dir="auto"
          />
          <Button block loading={pending} onClick={() => void send()}>
            {t("send")}
          </Button>
        </>
      ) : null}
    </section>
  );
}
