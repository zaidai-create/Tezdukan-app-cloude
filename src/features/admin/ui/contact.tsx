import { cn } from "cn";
import { BellPlus, MapPin, MessageSquareShare, Phone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { mapsHref, telHref, whatsappHref } from "@/lib/contact";
import { normalizePkMobile } from "@/lib/phone";

/** The look of these pills, for a button that stands beside them. */
export const contactPill =
  "glass-chip inline-flex h-11 items-center gap-2 rounded-full px-4 text-base font-semibold text-ink transition-transform duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] [&_svg]:size-[18px] [&_svg]:text-primary-strong";

/** Call, WhatsApp, a message in the app and the map, for whichever of them there is. */
export async function ContactLinks({
  phone,
  whatsapp,
  lat,
  lng,
  notify = false,
  children,
  className,
}: {
  phone: string | null;
  /** Another number for WhatsApp; the phone itself unless given. */
  whatsapp?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** The number is an account's, and this desk may send notifications. */
  notify?: boolean;
  /** Something else to do for them, in the same row (with `contactPill`). */
  children?: ReactNode;
  className?: string;
}) {
  const t = await getTranslations("admin");
  const tel = telHref(phone);
  // A landline has no WhatsApp.
  const mobile = whatsapp || (phone && normalizePkMobile(phone) ? phone : null);
  const chat = whatsappHref(mobile);
  const map = mapsHref(lat, lng);
  if (!tel && !chat && !map && !children) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {tel ? (
        <a href={tel} className={contactPill}>
          <Phone aria-hidden strokeWidth={1.75} />
          {t("list.call")}
        </a>
      ) : null}
      {chat ? (
        <a href={chat} target="_blank" rel="noopener noreferrer" className={contactPill}>
          <MessageSquareShare aria-hidden strokeWidth={1.75} />
          {t("list.whatsapp")}
        </a>
      ) : null}
      {notify && phone ? (
        <Link
          href={`/admin/broadcast?${new URLSearchParams({ to: "one", phone })}`}
          className={contactPill}
        >
          <BellPlus aria-hidden strokeWidth={1.75} />
          {t("list.notify")}
        </Link>
      ) : null}
      {map ? (
        <a href={map} target="_blank" rel="noopener noreferrer" className={contactPill}>
          <MapPin aria-hidden strokeWidth={1.75} />
          {t("approvals.map")}
        </a>
      ) : null}
      {children}
    </div>
  );
}
