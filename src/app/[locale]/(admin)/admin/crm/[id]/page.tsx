import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LeadPage } from "@/features/admin/crm/lead-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.crm");
  return { title: t("title") };
}

export default function Page({ params }: PageProps<"/[locale]/admin/crm/[id]">) {
  return <LeadPage params={params} />;
}
