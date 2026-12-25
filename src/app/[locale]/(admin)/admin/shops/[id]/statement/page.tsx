import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { StatementPage } from "@/features/admin/money/statement-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.money.statement");
  return { title: t("title") };
}

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/shops/[id]/statement">) {
  return <StatementPage params={params} searchParams={searchParams} />;
}
