import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ReportsPage } from "@/features/admin/reports/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.reports");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/reports">) {
  return <ReportsPage searchParams={searchParams} />;
}
