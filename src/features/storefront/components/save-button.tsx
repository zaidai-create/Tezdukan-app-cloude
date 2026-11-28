"use client";

import { cn } from "cn";
import { Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { useSavedIds, useToggleSaved } from "../saved";

/**
 * The heart: saves a product for later (Account > Saved items) or takes it off the list. Small
 * on a product tile, larger on the product page.
 */
export function SaveButton({
  inventoryId,
  name,
  size = "sm",
  className,
}: {
  inventoryId: string;
  name: string;
  size?: "sm" | "lg";
  className?: string;
}) {
  const t = useTranslations("storefront.saved");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const { data: saved } = useSavedIds();
  const toggle = useToggleSaved();
  const on = saved?.has(inventoryId) ?? false;

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? t("unsave", { name }) : t("save", { name })}
      onClick={(event) => {
        event.stopPropagation();
        haptic("tap");
        toggle.mutate(inventoryId, {
          onSuccess: (now) => {
            if (now) {
              toast.success(t("added"), {
                action: { label: t("view"), onClick: () => router.push("/saved") },
              });
            } else {
              // Taking it off the list is easy to do by accident: offer it back.
              toast(t("removed"), {
                action: { label: tCommon("undo"), onClick: () => toggle.mutate(inventoryId) },
              });
            }
          },
          onError: () => toast.error(t("error")),
        });
      }}
      className={cn(
        "relative flex items-center justify-center rounded-full bg-surface/95 shadow-card transition-transform duration-150 active:scale-90 motion-reduce:transition-none",
        size === "sm" ? "size-8 after:absolute after:-inset-2" : "size-11 shadow-raised",
        className,
      )}
    >
      <Heart
        aria-hidden
        strokeWidth={1.75}
        className={cn(
          size === "sm" ? "size-[18px]" : "size-5",
          on ? "fill-danger text-danger" : "text-ink",
        )}
      />
    </button>
  );
}
