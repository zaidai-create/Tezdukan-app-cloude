import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LivePage } from "@/features/admin/live/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.live");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/live">) {
  return <LivePage searchParams={searchParams} />;
}
