import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OrderPage } from "@/features/admin/orders/order-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.orders");
  return { title: t("title") };
}

export default function Page({ params }: PageProps<"/[locale]/admin/orders/[kind]/[id]">) {
  return <OrderPage params={params} />;
}
