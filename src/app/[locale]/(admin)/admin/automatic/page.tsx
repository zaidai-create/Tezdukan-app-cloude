import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AutomaticPage } from "@/features/admin/automatic/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.automatic");
  return { title: t("title") };
}

export default function Page() {
  return <AutomaticPage />;
}
