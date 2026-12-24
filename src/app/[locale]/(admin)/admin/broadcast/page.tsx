import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BroadcastPage } from "@/features/admin/broadcast/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.broadcast");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/broadcast">) {
  return <BroadcastPage searchParams={searchParams} />;
}
