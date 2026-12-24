import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CatalogPage } from "@/features/admin/catalog/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.catalog");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/catalog">) {
  return <CatalogPage searchParams={searchParams} />;
}
