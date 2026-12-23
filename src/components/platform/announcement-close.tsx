"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { ANNOUNCEMENT_COOKIE } from "@/lib/platform/schema";

/** Closes the announcement and remembers it for a month (a new announcement shows again). */
export function AnnouncementClose({ id }: { id: string }) {
  const t = useTranslations("platform");
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      aria-label={t("closeAnnouncement")}
      onClick={() => {
        document.cookie = `${ANNOUNCEMENT_COOKIE}=${id}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
        button.current?.closest("[data-announcement]")?.setAttribute("hidden", "");
      }}
      className="-my-1 -me-2 flex size-12 shrink-0 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100"
    >
      <X aria-hidden className="size-5" strokeWidth={1.75} />
    </button>
  );
}
