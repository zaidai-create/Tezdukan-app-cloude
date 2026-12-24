import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActivityPage } from "@/features/admin/activity/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.activity");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/activity">) {
  return <ActivityPage searchParams={searchParams} />;
}
