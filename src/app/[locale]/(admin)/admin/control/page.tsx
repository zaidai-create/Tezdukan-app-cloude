import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ControlPage } from "@/features/admin/control/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.control");
  return { title: t("title") };
}

export default function Page() {
  return <ControlPage />;
}
