import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { QualityPage } from "@/features/admin/quality/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.quality");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/quality">) {
  return <QualityPage searchParams={searchParams} />;
}
