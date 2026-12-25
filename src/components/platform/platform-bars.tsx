import { cn } from "cn";
import {
  BadgePercent,
  ChevronRight,
  CircleAlert,
  Clock3,
  Info,
  type LucideIcon,
  Megaphone,
  PauseCircle,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { getPlatform } from "@/lib/platform/config";
import {
  ANNOUNCEMENT_COOKIE,
  announcementId,
  announcementShowing,
  announcementText,
  type AnnouncementAudience,
  type AnnouncementTone,
  clockLabel,
  maintenanceMessage,
  orderingMessage,
  orderingState,
} from "@/lib/platform/schema";
import { AnnouncementClose } from "./announcement-close";

const tones: Record<AnnouncementTone, { className: string; icon: LucideIcon }> = {
  info: { className: "bg-primary-soft text-primary-strong", icon: Megaphone },
  offer: { className: "bg-awning-soft text-awning-ink", icon: BadgePercent },
  warning: { className: "bg-danger-soft text-danger-ink", icon: CircleAlert },
};

function Bar({
  tone,
  icon: Icon,
  title,
  children,
  end,
  announcement = false,
}: {
  tone: AnnouncementTone;
  icon: LucideIcon;
  title?: string;
  children: ReactNode;
  end?: ReactNode;
  announcement?: boolean;
}) {
  return (
    <div
      role="status"
      data-announcement={announcement ? "" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-md px-3.5 py-2.5 text-sm [&[hidden]]:hidden",
        tones[tone].className,
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children}
      </div>
      {end}
    </div>
  );
}

/**
 * What the team is telling people right now, under the header: orders paused or closed for the
 * night, then the announcement. Read with the header, so nothing below it jumps later.
 */
export async function PlatformBars({ audience }: { audience: AnnouncementAudience }) {
  const [config, locale, jar, t] = await Promise.all([
    getPlatform(),
    getLocale(),
    cookies(),
    getTranslations("platform"),
  ]);
  const now = new Date();
  const kind = audience === "customer" ? "customer" : audience === "dukandar" ? "stock" : null;
  const ordering = kind ? orderingState(config, kind, now) : { open: true as const };
  const text = announcementShowing(config, audience, now) ? announcementText(config, locale) : null;
  const id = announcementId(config);
  const closed = jar.get(ANNOUNCEMENT_COOKIE)?.value === id;
  const maintenance = audience === "website" && config.maintenance.on;
  if (ordering.open && !maintenance && (!text || closed)) return null;

  const { link, tone } = config.announcement;
  const words = <span className="font-semibold text-pretty">{text}</span>;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 pt-3 pb-1">
      {maintenance ? (
        <Bar tone="warning" icon={CircleAlert} title={t("maintenanceTitle")}>
          <p>{maintenanceMessage(config, locale) ?? t("maintenanceBody")}</p>
        </Bar>
      ) : null}
      {ordering.open ? null : (
        <Bar
          tone="offer"
          icon={ordering.why === "hours" ? Clock3 : PauseCircle}
          title={ordering.why === "hours" ? t("hoursTitle") : t(`paused.${kind ?? "customer"}`)}
        >
          <p>
            {orderingMessage(config, locale) ??
              (ordering.why === "hours"
                ? t("hoursBody", {
                    opens: clockLabel(ordering.opensAt),
                    closes: clockLabel(ordering.closesAt),
                  })
                : t("pausedBody"))}
          </p>
        </Bar>
      )}
      {text && !closed ? (
        <Bar
          tone={tone}
          icon={tone === "info" && !link ? Info : tones[tone].icon}
          announcement
          end={<AnnouncementClose id={id} />}
        >
          {link?.startsWith("/") ? (
            <Link href={link} className="flex min-h-8 items-center gap-1">
              {words}
              <ChevronRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
            </Link>
          ) : link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-8 items-center gap-1"
            >
              {words}
              <ChevronRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
            </a>
          ) : (
            <p>{words}</p>
          )}
        </Bar>
      ) : null}
    </div>
  );
}
