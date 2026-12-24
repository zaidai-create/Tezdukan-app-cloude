import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OrgPage } from "@/features/admin/orgs/org-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.orgs");
  return { title: t("title") };
}

export default function Page({
  params,
  searchParams,
}: PageProps<"/[locale]/admin/distributors/[id]">) {
  return <OrgPage params={params} searchParams={searchParams} />;
}
