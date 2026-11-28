import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SavedPage } from "@/features/storefront/pages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("storefront.saved");
  return { title: t("title") };
}

export default function Page() {
  return <SavedPage />;
}
