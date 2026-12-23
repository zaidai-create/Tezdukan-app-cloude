import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthHeading } from "@/features/auth/components/auth-heading";
import { ForgotForm } from "@/features/auth/components/forgot-form";
import { builtInSupport, getSupportContact } from "@/lib/platform/contact";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("forgotTitle") };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("auth");
  return (
    <>
      <AuthHeading title={t("forgotTitle")} subtitle={t("forgotSubtitle")} />
      <Suspense fallback={<ForgotForm supportPhone={builtInSupport.whatsapp} />}>
        <ForgotWithSupport />
      </Suspense>
    </>
  );
}

/** The team may have a new WhatsApp number since the app was built. */
async function ForgotWithSupport() {
  const { whatsapp } = await getSupportContact();
  return <ForgotForm supportPhone={whatsapp} />;
}
