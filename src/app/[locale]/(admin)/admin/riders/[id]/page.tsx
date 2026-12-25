import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RiderPage } from "@/features/admin/riders/rider-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.riders");
  return { title: t("title") };
}

export default function Page({ params }: PageProps<"/[locale]/admin/riders/[id]">) {
  return <RiderPage params={params} />;
}
