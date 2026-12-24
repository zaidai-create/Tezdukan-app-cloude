import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ProductPage } from "@/features/admin/catalog/product-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.catalog");
  return { title: t("title") };
}

export default function Page({ params }: PageProps<"/[locale]/admin/catalog/[id]">) {
  return <ProductPage params={params} />;
}
