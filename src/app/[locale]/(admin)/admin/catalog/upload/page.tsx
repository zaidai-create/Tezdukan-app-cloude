import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { UploadPage } from "@/features/admin/upload/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.upload.product");
  return { title: t("title") };
}

export default function Page() {
  return <UploadPage kind="product" />;
}
