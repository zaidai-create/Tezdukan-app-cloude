import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PromotionsPage } from "@/features/admin/promotions/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.promotions");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/promotions">) {
  return <PromotionsPage searchParams={searchParams} />;
}
