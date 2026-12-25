import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OrgsPage } from "@/features/admin/orgs/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.orgs");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/distributors">) {
  return <OrgsPage searchParams={searchParams} />;
}
