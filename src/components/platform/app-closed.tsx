import { Mail, MessageCircle, Phone, UserRoundX, Wrench } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Awning } from "@/components/brand/awning";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import type { AppRole } from "@/lib/auth/roles";
import { getShellSession } from "@/lib/auth/session";
import { telHref, whatsappHref } from "@/lib/contact";
import { getMyAccess, getPlatform } from "@/lib/platform/config";
import { getSupportContact } from "@/lib/platform/contact";
import { maintenanceMessage } from "@/lib/platform/schema";
import { SignOutButton } from "./sign-out-button";

/**
 * Stands in for the whole app while the team has closed it (maintenance) or has paused this
 * person's account. globals.css hides everything beside it, so it is the only thing on screen.
 * The team itself goes on using the app during maintenance, to check its work.
 */
export async function AppClosed({ role }: { role: AppRole }) {
  if (role === "admin") return null;
  const session = await getShellSession();
  if (!session) return null;
  const [config, access] = await Promise.all([getPlatform(), getMyAccess()]);
  const blocked = access.blocked !== null;
  if (!blocked && (!config.maintenance.on || access.desks.length > 0)) return null;

  const [t, locale, format, support] = await Promise.all([
    getTranslations("platform"),
    getLocale(),
    getFormatter(),
    getSupportContact(),
  ]);
  const backAt = config.maintenance.back_at ? new Date(config.maintenance.back_at) : null;
  const whatsapp = whatsappHref(support.whatsapp);
  const tel = telHref(support.phone);
  const Icon = blocked ? UserRoundX : Wrench;
  return (
    <div data-app-closed className="flex min-h-dvh w-full flex-col bg-canvas">
      <Awning height={18} />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center">
        <Logo />
        <span className="mt-4 flex size-20 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
          <Icon aria-hidden className="size-9" strokeWidth={1.75} />
        </span>
        <h1 className="font-heading text-2xl font-bold text-balance text-ink">
          {blocked ? t("blockedTitle") : t("maintenanceTitle")}
        </h1>
        <p className="text-base text-pretty text-muted">
          {blocked
            ? t("blockedBody")
            : (maintenanceMessage(config, locale) ?? t("maintenanceBody"))}
        </p>
        {blocked && access.blocked ? (
          <p dir="auto" className="w-full rounded-md bg-danger-soft px-4 py-3 text-danger-ink">
            {access.blocked}
          </p>
        ) : null}
        {!blocked && backAt && backAt > new Date() ? (
          <p className="num rounded-full bg-primary-soft px-4 py-2 font-semibold text-primary-strong">
            {t("backAt", {
              time: format.dateTime(backAt, {
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              }),
            })}
          </p>
        ) : null}
        <div className="mt-2 flex w-full flex-col gap-3">
          {whatsapp ? (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ size: "lg", block: true })}
            >
              <MessageCircle aria-hidden />
              {t("askSupport")}
            </a>
          ) : null}
          {tel ? (
            <a
              href={tel}
              className={buttonVariants({ variant: "secondary", size: "lg", block: true })}
            >
              <Phone aria-hidden />
              {t("callSupport")}
            </a>
          ) : null}
          {support.email ? (
            <a
              href={`mailto:${support.email}`}
              className={buttonVariants({ variant: "secondary", size: "lg", block: true })}
            >
              <Mail aria-hidden />
              {support.email}
            </a>
          ) : null}
          <SignOutButton />
        </div>
      </main>
    </div>
  );
}
