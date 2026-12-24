import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShopPage } from "@/features/admin/shops/shop-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.shops");
  return { title: t("title") };
}

export default function Page({ params, searchParams }: PageProps<"/[locale]/admin/shops/[id]">) {
  return <ShopPage params={params} searchParams={searchParams} />;
}
