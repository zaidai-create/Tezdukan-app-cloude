import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ReviewsPage } from "@/features/admin/reviews/page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.reviews");
  return { title: t("title") };
}

export default function Page({ searchParams }: PageProps<"/[locale]/admin/reviews">) {
  return <ReviewsPage searchParams={searchParams} />;
}
