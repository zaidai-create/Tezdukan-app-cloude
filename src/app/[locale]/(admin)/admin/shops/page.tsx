import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ShopsPage } from "@/features/admin/shops/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.shops");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/shops">) {
  return <ShopsPage searchParams={searchParams} />;
}
