import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CrmPage } from "@/features/admin/crm/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.crm");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/crm">) {
  return <CrmPage searchParams={searchParams} />;
}
