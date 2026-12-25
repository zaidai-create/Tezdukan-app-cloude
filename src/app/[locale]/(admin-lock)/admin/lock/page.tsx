import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LockPage } from "@/features/admin/lock/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.lock");
  return { title: t("metaTitle") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/lock">) {
  return <LockPage searchParams={searchParams} />;
}
