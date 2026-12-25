import { MessageCircle, Store, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { whatsappHref } from "@/lib/contact";
import { getSupportContact } from "@/lib/platform/contact";

/** The team is not taking new dukans or distributors just now. */
export async function RegistrationClosed({ kind }: { kind: "dukan" | "distributor" }) {
  const [t, support] = await Promise.all([getTranslations("platform"), getSupportContact()]);
  const whatsapp = whatsappHref(support.whatsapp);
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10">
      <EmptyState
        icon={kind === "dukan" ? Store : Truck}
        title={t(kind === "dukan" ? "closed.dukans" : "closed.distributors")}
        description={t("closed.hint")}
        action={
          <div className="flex flex-col items-stretch gap-3">
            {whatsapp ? (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: "lg" })}
              >
                <MessageCircle aria-hidden />
                {t("askSupport")}
              </a>
            ) : null}
            <Link href="/account" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {t("goBack")}
            </Link>
          </div>
        }
      />
    </div>
  );
}
