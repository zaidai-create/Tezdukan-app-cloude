import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MoneyPage } from "@/features/admin/money/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.money");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/money">) {
  return <MoneyPage searchParams={searchParams} />;
}
