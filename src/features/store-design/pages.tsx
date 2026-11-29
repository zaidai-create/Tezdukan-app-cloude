import { ArrowLeft, ExternalLink, Palette } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireDistributor } from "@/features/distributor/data";
import { getShopStorefront } from "@/features/online-dukan/data";
import { requireDukan } from "@/features/ordering/data";
import { Link } from "@/i18n/navigation";
import { BrandEditor } from "./components/brand-editor";
import { ShopDesigner } from "./components/shop-designer";
import { getOrgBrand, getShopDesign } from "./data";

function DesignSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-5" aria-hidden>
      <Skeleton className="h-12 w-56 rounded-md" />
      <Skeleton className="h-72 w-full rounded-[22px]" />
      <Skeleton className="h-16 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  );
}

async function Header({
  title,
  subtitle,
  back,
}: {
  title: string;
  subtitle: string;
  back: string;
}) {
  const t = await getTranslations("storeDesign");
  return (
    <header className="flex items-center gap-3">
      <Link
        href={back}
        aria-label={t("back")}
        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card"
      >
        <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="font-heading text-2xl font-bold text-ink">{title}</h1>
        <p className="text-sm text-muted">{subtitle}</p>
      </div>
    </header>
  );
}

async function ShopDesignContent() {
  await connection();
  const { shopId } = await requireDukan("/dukan/store/design");
  const [t, store] = await Promise.all([getTranslations("storeDesign"), getShopStorefront(shopId)]);
  if (!store.can_edit) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <EmptyState icon={Palette} title={t("noAccess")} />
      </div>
    );
  }
  const design = await getShopDesign(shopId);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-5">
      <Header title={t("title")} subtitle={t("subtitle")} back="/dukan/store" />
      {/* A plain link through the switch route: the shop page is a shopper's page, and the
          dukandar is acting as the dukan until the switch, which then opens the shop itself. */}
      <a
        href={`/api/context/switch?${new URLSearchParams({ role: "customer", next: `/shops/${store.slug}` })}`}
        className={buttonVariants({ variant: "secondary", block: true })}
      >
        <ExternalLink aria-hidden />
        {t("viewStore")}
      </a>
      <ShopDesigner
        shopId={shopId}
        name={store.name}
        tagline={store.tagline}
        coverPath={store.cover_path}
        logoPath={store.photo_path}
        design={design}
      />
    </div>
  );
}

/** "Design my store": theme colour, announcement, gallery and picks, with a live preview. */
export function ShopDesignPage() {
  return (
    <Suspense fallback={<DesignSkeleton />}>
      <ShopDesignContent />
    </Suspense>
  );
}

async function BrandContent() {
  await connection();
  const { orgId } = await requireDistributor("/distributor/brand");
  const [t, brand] = await Promise.all([getTranslations("storeDesign"), getOrgBrand(orgId)]);
  if (!brand || !brand.can_edit) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10">
        <EmptyState icon={Palette} title={t("noAccess")} />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-5">
      <Header title={t("brandTitle")} subtitle={t("brandSubtitle")} back="/distributor" />
      <BrandEditor brand={brand} />
    </div>
  );
}

/** The distributor's brand page editor. */
export function BrandPage() {
  return (
    <Suspense fallback={<DesignSkeleton />}>
      <BrandContent />
    </Suspense>
  );
}
