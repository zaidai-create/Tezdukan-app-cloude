import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ContentPage } from "@/features/admin/content/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.content");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/content">) {
  return <ContentPage searchParams={searchParams} />;
}
