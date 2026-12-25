"use client";

import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";

/** Back to where the person came from; a link opened from outside goes to the first page. */
export function BackButton({ home }: { home: string }) {
  const t = useTranslations("help");
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={t("back")}
      onClick={() => (window.history.length > 1 ? router.back() : router.push(home))}
      className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card"
    >
      <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" strokeWidth={1.75} />
    </button>
  );
}
