import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PeoplePage } from "@/features/admin/people/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.users");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/users">) {
  return <PeoplePage searchParams={searchParams} />;
}
