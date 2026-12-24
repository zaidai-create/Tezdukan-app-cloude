import { cn } from "cn";
import { Clock3, Headset, type LucideIcon, Mail, MessageSquareShare, Phone } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { Awning } from "@/components/brand/awning";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatPkMobile } from "@/lib/phone";
import { getSupportContact } from "@/lib/platform/contact";
import { BackButton } from "./back-button";
import { getHelp } from "./data";
import { HelpCentre } from "./help-centre";
import type { HelpAudience } from "./topics";

/** Where the help centre is shown: on its own for customers and visitors, or inside an app. */
export type HelpArea = "everyone" | "dukan" | "distributor";

const audience: Record<HelpArea, HelpAudience> = {
  everyone: "customers",
  dukan: "dukandars",
  distributor: "distributors",
};
const chat: Record<HelpArea, string> = {
  everyone: "/account/support",
  dukan: "/dukan/chat/support",
  distributor: "/distributor/chat/support",
};
const home: Record<HelpArea, string> = {
  everyone: "/",
  dukan: "/dukan",
  distributor: "/distributor",
};

/**
 * The help centre: common questions with their answers, and how to reach the team. The answers
 * are kept by the team in the control panel (Customer care > Help questions).
 */
export async function HelpPage({ area }: { area: HelpArea }) {
  const [t, locale] = await Promise.all([getTranslations("help"), getLocale()]);
  const topics = await getHelp(audience[area], locale);
  const Page = area === "everyone" ? "main" : "div";
  return (
    <Page className={cn("bg-canvas", area === "everyone" && "min-h-dvh")}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-5 pb-12">
        <header className="overflow-hidden rounded-xl border border-border/60 bg-surface shadow-card">
          <Awning height={12} stripe={18} />
          <div className="flex items-center gap-3 px-4 pt-3 pb-4">
            <BackButton home={home[area]} />
            <div className="min-w-0">
              <h1 className="font-heading text-2xl font-bold text-ink">{t("title")}</h1>
              <p className="text-sm text-muted">{t("hint")}</p>
            </div>
          </div>
        </header>
        <HelpCentre
          topics={topics ?? []}
          failed={topics === null}
          chatHref={chat[area]}
          contact={
            <Suspense fallback={<ContactSkeleton />}>
              <Contact area={area} />
            </Suspense>
          }
        />
      </div>
    </Page>
  );
}

const tile =
  "flex min-h-14 items-center gap-3 rounded-lg px-4 py-3 text-start font-semibold transition-transform duration-150 active:scale-[0.98]";

function Way({
  href,
  icon: Icon,
  label,
  detail,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  detail: ReactNode;
}) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noopener noreferrer"
      className={cn(tile, "border border-border/60 bg-surface text-ink shadow-card")}
    >
      <Icon aria-hidden className="size-6 shrink-0 text-primary-strong" strokeWidth={1.75} />
      <span className="min-w-0">
        <span className="block">{label}</span>
        <span className="block truncate text-sm font-normal text-muted">{detail}</span>
      </span>
    </a>
  );
}

const Number = ({ phone }: { phone: string | null }) => (
  <bdi dir="ltr" className="num">
    {formatPkMobile(phone ?? "")}
  </bdi>
);

/** The ways to reach a person: only those the team has filled in. */
async function Contact({ area }: { area: HelpArea }) {
  const [t, chatWords, support] = await Promise.all([
    getTranslations("help"),
    getTranslations("chat"),
    getSupportContact(),
  ]);
  const whatsapp = whatsappHref(support.whatsapp);
  const phone = telHref(support.phone);
  return (
    <section aria-label={t("contact")} className="flex flex-col gap-2.5">
      <Link
        href={chat[area]}
        className={cn(tile, "sheen bg-action text-on-action shadow-glow inset-shadow-edge")}
      >
        <Headset aria-hidden className="size-6 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0">
          <span className="block">{t("chat")}</span>
          <span className="block text-sm font-normal text-on-action/85">{t("chatHint")}</span>
        </span>
      </Link>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
        {whatsapp ? (
          <Way
            href={whatsapp}
            icon={MessageSquareShare}
            label={t("whatsapp")}
            detail={<Number phone={support.whatsapp} />}
          />
        ) : null}
        {phone ? (
          <Way
            href={phone}
            icon={Phone}
            label={t("call")}
            detail={<Number phone={support.phone} />}
          />
        ) : null}
        {support.email ? (
          <Way
            href={`mailto:${support.email}`}
            icon={Mail}
            label={t("email")}
            detail={<bdi dir="ltr">{support.email}</bdi>}
          />
        ) : null}
      </div>
      <p className="flex items-center gap-2 px-1 text-sm text-muted">
        <Clock3 aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        <span dir="auto">{t("hours", { hours: support.hours ?? chatWords("usualHours") })}</span>
      </p>
    </section>
  );
}

function ContactSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      <Skeleton className="h-16 w-full rounded-lg" />
      <Skeleton className="h-16 w-full rounded-lg" />
      <Skeleton className="h-5 w-48" />
    </div>
  );
}
