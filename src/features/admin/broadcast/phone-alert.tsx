"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import { LogoMark } from "@/components/brand/logo";

/** One notification, the way a phone draws it: who it is from, the title, a few lines. */
export function PhoneAlert({
  title,
  body,
  className,
}: {
  title: string;
  body: string;
  className?: string;
}) {
  const t = useTranslations("admin.broadcast");
  return (
    <div className={cn("rounded-xl bg-surface p-3.5 text-ink shadow-raised", className)}>
      <p className="flex items-center gap-2 text-sm text-muted">
        <LogoMark className="size-5" />
        <span className="font-semibold text-ink">{t("sender")}</span>
        <span>· {t("now")}</span>
      </p>
      <p dir="auto" className="mt-1.5 truncate text-base font-semibold">
        {title}
      </p>
      <p dir="auto" className="line-clamp-4 text-sm text-pretty text-ink/80">
        {body}
      </p>
    </div>
  );
}
