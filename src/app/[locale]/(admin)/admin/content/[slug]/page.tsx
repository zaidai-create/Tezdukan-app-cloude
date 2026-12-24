import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ContentEditorPage } from "@/features/admin/content/editor-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.content");
  return { title: t("title") };
}

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/content/[slug]">) {
  return <ContentEditorPage params={params} searchParams={searchParams} />;
}
