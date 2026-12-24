import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SupportPage } from "@/features/admin/support/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.support");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/support">) {
  return <SupportPage searchParams={searchParams} />;
}
