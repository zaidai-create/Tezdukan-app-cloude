import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SupportChatPage } from "@/features/admin/support/chat-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.support");
  return { title: t("title") };
}

export default function Page({ params }: PageProps<"/[locale]/admin/support/[id]">) {
  return <SupportChatPage params={params} />;
}
