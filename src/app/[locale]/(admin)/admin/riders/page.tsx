import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RidersPage } from "@/features/admin/riders/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.riders");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/riders">) {
  return <RidersPage searchParams={searchParams} />;
}
