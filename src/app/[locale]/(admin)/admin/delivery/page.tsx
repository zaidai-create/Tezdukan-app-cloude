import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DeliveryPage } from "@/features/admin/delivery/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.deliveryPage");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/delivery">) {
  return <DeliveryPage searchParams={searchParams} />;
}
