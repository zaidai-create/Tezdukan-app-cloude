import {
  ChevronRight,
  CircleAlert,
  Coffee,
  CookingPot,
  Heart,
  Moon,
  PackageSearch,
  Store,
  Sunrise,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import Image from "next/image";
import { Fragment, Suspense, type ReactNode } from "react";
import { cn } from "cn";
import type { CategoryTint } from "@/components/commerce/category-tile";
import { categoryTint } from "@/features/ordering/category-style";
import { BannerCarousel } from "@/features/ordering/components/banner-carousel";
import { storageUrl } from "@/features/ordering/images";
import { EmptyState } from "@/components/states/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { requireRole } from "@/lib/auth/session";
import { getPlatform } from "@/lib/platform/config";
import { type HomeSectionId, orderingState } from "@/lib/platform/schema";
import { getMyAddresses } from "@/features/addresses/data";
import { getStorefrontDesign } from "@/features/store-design/data";
import { BackToTop } from "./components/back-to-top";
import { CartView } from "./components/cart-view";
import { CategoryDirectory } from "./components/category-directory";
import { CategoryTabs } from "./components/category-tabs";
import { CustomerCartBar } from "./components/customer-cart-bar";
import { BrandShowcase, CategorySpotlights, type BrandShelf } from "./components/home-sections";
import { ProductGrid, ProductRail } from "./components/product-grid";
import { DeliveryPill } from "./components/checkout/address-section";
import { LocationPrompt } from "./components/location-picker";
import { getCustomerLocation } from "./location";
import { SearchScreen } from "./components/search-screen";
import { ShopCard } from "./components/shop-card";
import { ShopDirectory } from "./components/shop-directory";
import { ShopHeader } from "./components/shop-header";
import { ShopReviews } from "./components/shop-reviews";
import { ShopShelf } from "./components/shop-shelf";
import {
  getDeliveryZones,
  getHomeBanners,
  getNearbyShops,
  getStorefrontBrands,
  getStorefrontCategories,
  getStorefrontProducts,
  getStorefrontShop,
  getBuyAgain,
  getSavedProducts,
  shopDeliversHere,
} from "./data";
import {
  productSorts,
  type ProductSort,
  type StorefrontCategory,
  type StorefrontProduct,
} from "./schemas";
import { ActiveOrderCard } from "@/features/customer-orders/components/order-parts";
import { getMyCustomerOrders } from "@/features/customer-orders/data";
import { discountPercent } from "@/lib/money";

const activeStatuses = ["placed", "accepted", "packed", "out_for_delivery"] as const;
const isActive = (status: string) => (activeStatuses as readonly string[]).includes(status);

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** A shelf: three tiles across with a line for the size, the price and the name under each. */
function ShelfSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="grid grid-cols-3 gap-x-2.5 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
      {Array.from({ length: rows * 3 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="aspect-square rounded-2xl" />
          <Skeleton className="h-3.5 w-12 rounded-sm" />
          <Skeleton className="h-4 w-16 rounded-sm" />
          <Skeleton className="h-4 w-full rounded-sm" />
        </div>
      ))}
    </div>
  );
}

function TabsSkeleton() {
  return (
    <div className="-mx-4 flex gap-4 overflow-hidden border-b border-border/70 px-4 pt-2 pb-2.5">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex w-14 shrink-0 flex-col items-center gap-1.5">
          <Skeleton className="size-6 rounded-md" />
          <Skeleton className="h-3 w-12 rounded-sm" />
        </div>
      ))}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-5" aria-hidden>
      <TabsSkeleton />
      <Skeleton className="h-44 w-full rounded-[22px]" />
      <Skeleton className="h-6 w-32" />
      <ShelfSkeleton />
    </div>
  );
}

function SectionHeader({ title, href, action }: { title: string; href?: string; action?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-heading text-xl font-bold text-ink">{title}</h2>
      {href && action ? (
        <Link
          href={href}
          className="inline-flex min-h-12 shrink-0 items-center gap-0.5 text-sm font-semibold text-primary"
        >
          {action}
          <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Link>
      ) : null}
    </div>
  );
}

const isUrdu = (locale: string) => locale === "ur" || locale === "sd";
const categoryName = (category: StorefrontCategory, locale: string) =>
  isUrdu(locale) && category.name_ur ? category.name_ur : category.name;

/** Brands with at least three products on the shelf, the fullest first. */
function brandShelves(products: StorefrontProduct[]): BrandShelf[] {
  const byBrand = new Map<string, BrandShelf>();
  for (const product of products) {
    if (!product.brand_id || !product.brand_name) continue;
    const shelf = byBrand.get(product.brand_id) ?? {
      id: product.brand_id,
      name: product.brand_name,
      products: [],
    };
    shelf.products.push(product);
    byBrand.set(product.brand_id, shelf);
  }
  return (
    [...byBrand.values()]
      // A brand card shows three packs: it needs three products, two of them with a photo.
      .filter(
        (shelf) =>
          shelf.products.length >= 3 &&
          shelf.products.filter((product) => product.image_path).length >= 2,
      )
      // Photos first inside a brand, so its card shows real packs where there are any.
      .map((shelf) => ({
        ...shelf,
        products: [...shelf.products].sort(
          (a, b) => Number(Boolean(b.image_path)) - Number(Boolean(a.image_path)),
        ),
      }))
      .sort((a, b) => b.products.length - a.products.length)
      .slice(0, 4)
  );
}

// ------------------------------------------------------------------------------------------------
// Home: the store's front, one aisle after another
// ------------------------------------------------------------------------------------------------

async function HomeContent() {
  await connection();
  const session = await requireRole("customer", "/");
  const [
    t,
    locale,
    categories,
    shops,
    allProducts,
    addresses,
    orders,
    buyAgain,
    location,
    zones,
    banners,
    platform,
  ] = await Promise.all([
    getTranslations(),
    getLocale(),
    getStorefrontCategories(),
    getNearbyShops(),
    getStorefrontProducts({ limit: 150 }),
    getMyAddresses(),
    getMyCustomerOrders(session.userId),
    getBuyAgain(12),
    getCustomerLocation(),
    getDeliveryZones(),
    getHomeBanners(),
    getPlatform(),
  ]);
  const active = orders.find((order) => isActive(order.status));
  // Deals: the biggest savings against MRP first.
  const deals = allProducts
    .filter((product) => product.mrp_paisa && product.mrp_paisa > product.selling_price_paisa)
    .sort(
      (a, b) =>
        discountPercent(b.selling_price_paisa, b.mrp_paisa ?? 0) -
        discountPercent(a.selling_price_paisa, a.mrp_paisa ?? 0),
    )
    .slice(0, 12);
  const firstName = session.fullName.split(" ")[0] ?? "";
  const canOpenDukan =
    platform.features.new_dukans &&
    !session.contexts.some((context) => context.role === "dukandar");
  const canDistribute =
    platform.features.new_distributors &&
    !session.contexts.some((context) => context.role === "distributor");
  const stocked = categories.filter((category) => category.product_count > 0);
  // One shelf per aisle, like walking through a store: the fullest categories first.
  const shelves = stocked
    .map((category) => ({
      category,
      products: allProducts.filter((product) => product.category_id === category.id),
    }))
    .filter((shelf) => shelf.products.length >= 3)
    .sort((a, b) => b.products.length - a.products.length)
    .slice(0, 8);
  const brands = brandShelves(allProducts);
  const spotlights = [...stocked]
    .filter((category) => category.image_path)
    .sort((a, b) => b.product_count - a.product_count)
    .slice(0, 5);

  // The team decides which of these show, and in what order (control panel, App control).
  const sections: Record<HomeSectionId, ReactNode> = {
    banners:
      banners.length > 0 ? (
        <div className="-mx-4 first:pt-3">
          <BannerCarousel banners={banners} fallbackHref="/categories" />
        </div>
      ) : null,
    categories:
      stocked.length > 0 ? (
        <CategoryTabs
          categories={stocked}
          activeId={null}
          locale={locale}
          label={t("storefront.categoriesTitle")}
          allLabel={t("storefront.categories.all")}
        />
      ) : null,
    spotlights: <CategorySpotlights categories={spotlights} locale={locale} />,
    moment: <MomentRow products={allProducts} />,
    buy_again:
      buyAgain.length > 0 ? (
        <section className="flex flex-col gap-3">
          <SectionHeader title={t("storefront.buyAgainTitle")} />
          <ProductRail products={buyAgain} label={t("storefront.buyAgainTitle")} />
        </section>
      ) : null,
    deals:
      deals.length > 0 ? (
        <section className="flex flex-col gap-3">
          <SectionHeader
            title={t("storefront.dealsTitle")}
            href="/categories?sort=discount"
            action={t("storefront.seeAll")}
          />
          <ProductRail products={deals} label={t("storefront.dealsTitle")} />
        </section>
      ) : null,
    aisles: shelves
      .slice(0, 2)
      .map(({ category, products }) => (
        <Shelf key={category.id} category={category} locale={locale} products={products} />
      )),
    brands:
      brands.length > 0 ? (
        <section className="flex flex-col gap-3">
          <SectionHeader title={t("storefront.brandsTitle")} />
          <BrandShowcase brands={brands} />
        </section>
      ) : null,
    dukans:
      shops.length > 0 ? (
        <section className="flex flex-col gap-3">
          <SectionHeader
            title={t("storefront.nearbyTitle")}
            href="/shops"
            action={t("storefront.seeAll")}
          />
          <div className="-mx-4 flex snap-x [scrollbar-width:none] gap-3 overflow-x-auto px-4 pb-1">
            {shops.slice(0, 8).map((shop) => (
              <ShopCard key={shop.id} shop={shop} compact />
            ))}
          </div>
        </section>
      ) : null,
    more_aisles: shelves
      .slice(2)
      .map(({ category, products }) => (
        <Shelf key={category.id} category={category} locale={locale} products={products} />
      )),
    grow:
      canOpenDukan || canDistribute ? (
        <section className="flex flex-col gap-3">
          <SectionHeader title={t("storefront.growTitle")} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {canOpenDukan ? (
              <GrowCard
                href="/start/dukan"
                icon="store"
                title={t("account.registerDukan")}
                hint={t("storefront.becomeShopkeeperHint")}
              />
            ) : null}
            {canDistribute ? (
              <GrowCard
                href="/start/distributor"
                icon="truck"
                title={t("account.becomeDistributor")}
                hint={t("storefront.becomeDistributorHint")}
              />
            ) : null}
          </div>
        </section>
      ) : null,
  };
  const shown = platform.home.sections.filter((section) => section.on).map(({ id }) => id);
  // The category row is the way into the store: it leads, or follows the banners.
  const lead = shown.slice(0, shown.indexOf("categories") + 1);
  const isLead = lead.every((id) => id === "banners" || id === "categories");
  const top = isLead ? lead : [];
  const rest = shown.slice(top.length);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-4 pb-5">
      <h1 className="sr-only">
        {firstName ? t("home.greetingNamed", { name: firstName }) : t("home.greeting")}
      </h1>
      {top.map((id) => (
        <Fragment key={id}>{sections[id]}</Fragment>
      ))}

      {/* Dukans deliver only so far: nothing is shown until we know where the shopper is. */}
      {location ? null : <LocationPrompt addresses={addresses} zones={zones} />}
      {location && shops.length === 0 ? (
        <EmptyState
          icon={Store}
          title={t("storefront.location.noDukans")}
          description={t("storefront.location.noDukansHint")}
        />
      ) : null}

      {active ? <ActiveOrderCard order={active} /> : null}

      {rest.map((id) => (
        <Fragment key={id}>{sections[id]}</Fragment>
      ))}

      {location && shops.length > 0 && allProducts.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title={t("storefront.shops.empty")}
          description={t("storefront.shops.emptyHint")}
        />
      ) : null}

      <BackToTop />
      <CustomerCartBar />
    </div>
  );
}

/** One aisle on the home feed: two rows of its products, then the way to the rest. */
type Moment = "morning" | "lunch" | "evening" | "night";

/** What a household shops for at this hour in Hyderabad, as aisles of the store. */
const moments: Record<Moment, { icon: LucideIcon; aisles: readonly string[] }> = {
  morning: { icon: Sunrise, aisles: ["dairy", "tea-coffee"] },
  lunch: { icon: CookingPot, aisles: ["atta-rice-sugar", "cooking-oil-ghee", "spices-salt"] },
  evening: { icon: Coffee, aisles: ["tea-coffee", "snacks"] },
  night: { icon: Moon, aisles: ["snacks", "beverages"] },
};

function momentNow(): Moment {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Asia/Karachi",
    }).format(new Date()),
  );
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 20) return "evening";
  return "night";
}

/** A row picked for the hour: nashta in the morning, chai and snacks in the evening. */
async function MomentRow({ products }: { products: StorefrontProduct[] }) {
  const t = await getTranslations("storefront.moment");
  const moment = momentNow();
  const { icon: Icon, aisles } = moments[moment];
  const picks = products
    .filter((product) => product.in_stock && aisles.includes(product.category_slug ?? ""))
    .slice(0, 10);
  if (picks.length < 4) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-awning-soft text-awning-ink">
          <Icon aria-hidden className="size-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h2 className="font-heading text-xl leading-tight font-bold text-ink">
            {t(`${moment}.title`)}
          </h2>
          <p className="text-sm text-muted">{t(`${moment}.hint`)}</p>
        </div>
      </div>
      <ProductRail products={picks} label={t(`${moment}.title`)} />
    </section>
  );
}

const aisleCard: Record<CategoryTint, string> = {
  green: "bg-aisle-green",
  amber: "bg-aisle-amber",
  peach: "bg-aisle-brick",
  teal: "bg-aisle-teal",
  sand: "bg-aisle-plum",
  sky: "bg-aisle-ocean",
};

/**
 * One aisle of the store, as a deep-coloured card of its own: the aisle's name, how much is in
 * it and a real photo from it, then a white shelf of its products that swipes sideways, and
 * "See all". Each aisle keeps its colour everywhere, so a shopper learns them like signboards.
 */
async function Shelf({
  category,
  locale,
  products,
}: {
  category: StorefrontCategory;
  locale: string;
  products: StorefrontProduct[];
}) {
  const t = await getTranslations("storefront");
  const href = `/categories?c=${category.id}`;
  const image = storageUrl(category.image_path);
  return (
    <section
      className={cn(
        "relative flex flex-col gap-3 overflow-hidden rounded-[22px] p-3 pt-4 text-on-forest shadow-raised",
        aisleCard[categoryTint(category.tint)],
      )}
    >
      {/* Light falls from the top corner, like the app icon. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_0%_0%,rgb(255_255_255/0.16),transparent_60%)]"
      />
      <Link href={href} className="relative flex items-center gap-3 px-1">
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold tracking-[0.12em] text-on-forest/70 uppercase">
            {t("aisle.eyebrow")}
          </span>
          <h2 className="font-heading text-[22px] leading-tight font-bold">
            {categoryName(category, locale)}
          </h2>
          <span className="num mt-1 inline-flex items-center gap-0.5 text-sm font-semibold text-on-forest/85">
            {t("aisle.count", { count: products.length })}
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </span>
        </span>
        {image ? (
          <span className="relative size-[72px] shrink-0 rotate-3 overflow-hidden rounded-2xl bg-surface shadow-float ring-2 ring-on-forest/40">
            <Image src={image} alt="" fill sizes="72px" className="object-contain p-1.5" />
          </span>
        ) : null}
      </Link>
      <div className="relative rounded-[18px] bg-surface px-2.5 pt-2.5 pb-3 text-ink">
        <ProductRail
          products={products.slice(0, 10)}
          label={categoryName(category, locale)}
          showShop
          inset="panel"
        />
        {products.length > 3 ? (
          <Link
            href={href}
            className="mx-auto mt-3 flex h-10 w-fit items-center gap-1 rounded-full bg-subtle px-4 text-sm font-semibold text-ink active:scale-[0.98]"
          >
            <span className="num">{t("aisle.viewAll", { count: products.length })}</span>
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function GrowCard({
  href,
  icon,
  title,
  hint,
}: {
  href: string;
  icon: "store" | "truck";
  title: string;
  hint: string;
}) {
  const Icon = icon === "store" ? Store : Truck;
  return (
    <Link
      href={href}
      className="flex min-h-20 items-center gap-3 rounded-lg border border-border/60 bg-surface p-4 shadow-card transition-transform duration-150 ease-out active:scale-[0.98]"
    >
      <span
        className={cn(
          "flex size-12 shrink-0 items-center justify-center rounded-md",
          icon === "store"
            ? "bg-primary-soft text-primary-strong"
            : "bg-awning-soft text-awning-ink",
        )}
      >
        <Icon aria-hidden className="size-6" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{title}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
      <ChevronRight aria-hidden className="size-5 text-muted rtl:-scale-x-100" />
    </Link>
  );
}

export function StorefrontHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}

// ------------------------------------------------------------------------------------------------
// Categories: the store's signs, then one aisle or one brand in the order the shopper asks for
// ------------------------------------------------------------------------------------------------

async function CategoriesContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  await requireRole("customer", "/categories");
  const params = await searchParams;
  const query = first(params.q)?.trim().slice(0, 80) || undefined;
  const categoryParam = first(params.c);
  const brandParam = first(params.brand);
  const sortParam = first(params.sort);
  const sort: ProductSort = productSorts.find((option) => option === sortParam) ?? "relevance";
  const [t, locale, categories, location] = await Promise.all([
    getTranslations("storefront"),
    getLocale(),
    getStorefrontCategories(),
    getCustomerLocation(),
  ]);
  if (!location) {
    const [addresses, zones] = await Promise.all([getMyAddresses(), getDeliveryZones()]);
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        <LocationPrompt addresses={addresses} zones={zones} />
      </div>
    );
  }
  const stocked = categories.filter((category) => category.product_count > 0);
  const selected = query ? undefined : stocked.find((category) => category.id === categoryParam);
  const brand = brandParam
    ? (await getStorefrontBrands()).find((candidate) => candidate.id === brandParam)
    : undefined;

  // The Categories tab itself: every aisle under its sign.
  if (!query && !selected && !brand && sort === "relevance") {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-4 pb-5">
        <h1 className="sr-only">{t("categories.title")}</h1>
        {stocked.length > 0 ? (
          <CategoryDirectory categories={stocked} locale={locale} />
        ) : (
          <EmptyState
            icon={PackageSearch}
            title={t("categories.empty")}
            description={t("location.noDukansHint")}
          />
        )}
        <CustomerCartBar />
      </div>
    );
  }

  const products = await getStorefrontProducts({
    categoryId: selected?.id,
    brandId: brand?.id,
    query,
    sort,
    limit: 150,
  });
  const brandName = brand ? (isUrdu(locale) && brand.name_ur ? brand.name_ur : brand.name) : null;
  const title = query
    ? t("categories.resultsFor", { query })
    : brandName
      ? t("categories.brandTitle", { brand: brandName })
      : selected
        ? categoryName(selected, locale)
        : sort === "discount"
          ? t("dealsTitle")
          : t("popularTitle");
  // Sorting keeps whatever is being looked at.
  const sortHref = (option: ProductSort) => {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (selected) next.set("c", selected.id);
    if (brand) next.set("brand", brand.id);
    if (option !== "relevance") next.set("sort", option);
    const text = next.toString();
    return text ? `/categories?${text}` : "/categories";
  };
  const chip = (active: boolean) =>
    cn(
      "relative inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors after:absolute after:inset-x-0 after:-inset-y-1",
      active
        ? "border-primary bg-primary-soft text-primary-strong"
        : "border-border bg-surface text-ink",
    );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-5">
      <CategoryTabs
        categories={stocked}
        activeId={selected?.id ?? ""}
        locale={locale}
        label={t("categories.title")}
        allLabel={t("categories.all")}
      />
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="font-heading text-xl font-bold text-ink lg:text-2xl">{title}</h1>
        <p className="num shrink-0 text-sm text-muted">
          {t("categories.count", { count: products.length })}
        </p>
      </div>
      <nav
        aria-label={t("sort.label")}
        className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1"
      >
        {productSorts.map((option) => (
          <Link
            key={option}
            href={sortHref(option)}
            scroll={false}
            className={chip(option === sort)}
            aria-current={option === sort ? "true" : undefined}
          >
            {t(`sort.${option}`)}
          </Link>
        ))}
      </nav>
      {products.length > 0 ? (
        <ProductGrid products={products} />
      ) : (
        <EmptyState
          icon={PackageSearch}
          title={t("categories.empty")}
          description={t("categories.emptyHint")}
        />
      )}
      <BackToTop />
      <CustomerCartBar />
    </div>
  );
}

export function StorefrontCategoriesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoriesContent searchParams={searchParams} />
    </Suspense>
  );
}

// ------------------------------------------------------------------------------------------------
// Search
// ------------------------------------------------------------------------------------------------

async function SearchContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  await requireRole("customer", "/search");
  const [params, location] = await Promise.all([searchParams, getCustomerLocation()]);
  if (!location) {
    const [addresses, zones] = await Promise.all([getMyAddresses(), getDeliveryZones()]);
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        <LocationPrompt addresses={addresses} zones={zones} />
      </div>
    );
  }
  const [categories, brands] = await Promise.all([
    getStorefrontCategories(),
    getStorefrontBrands(),
  ]);
  return (
    <>
      <SearchScreen
        categories={categories.filter((category) => category.product_count > 0)}
        brands={brands}
        initialQuery={first(params.q)?.trim().slice(0, 80) ?? ""}
      />
      <CustomerCartBar />
    </>
  );
}

export function StorefrontSearchPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SearchContent searchParams={searchParams} />
    </Suspense>
  );
}

// ------------------------------------------------------------------------------------------------
// Nearby shops and one shop
// ------------------------------------------------------------------------------------------------

async function ShopsContent() {
  await connection();
  await requireRole("customer", "/shops");
  const [t, shops, location, addresses, zones] = await Promise.all([
    getTranslations("storefront"),
    getNearbyShops(),
    getCustomerLocation(),
    getMyAddresses(),
    getDeliveryZones(),
  ]);
  if (!location) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        <LocationPrompt addresses={addresses} zones={zones} />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
      <header>
        <h1 className="font-heading text-2xl font-bold text-ink lg:text-3xl">{t("shops.title")}</h1>
        <p className="text-base text-muted">{t("shops.subtitle")}</p>
      </header>
      <DeliveryPill
        addresses={addresses}
        zones={zones}
        selectedId={location.addressId}
        locationLabel={location.label}
        etaMinutes={null}
      />
      {shops.length > 0 ? (
        <ShopDirectory shops={shops} />
      ) : (
        <EmptyState
          icon={Store}
          title={t("location.noDukans")}
          description={t("location.noDukansHint")}
        />
      )}
      <CustomerCartBar />
    </div>
  );
}

export function NearbyShopsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopsContent />
    </Suspense>
  );
}

async function ShopContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: SearchParams;
}) {
  await connection();
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  await requireRole("customer", `/shops/${slug}`);
  const [t, locale, shop, categories, design] = await Promise.all([
    getTranslations("storefront"),
    getLocale(),
    getStorefrontShop(slug),
    getStorefrontCategories(),
    getStorefrontDesign(slug),
  ]);
  if (!shop) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <EmptyState icon={Store} title={t("shop.notFound")} />
      </div>
    );
  }
  // A shared link can open a dukan that is too far away: say so before the cart fills up.
  const deliversHere = await shopDeliversHere(shop.id);
  const stockedIds = new Set(shop.products.map((product) => product.category_id));
  const aisles = categories
    .filter((category) => stockedIds.has(category.id))
    .map((category) => ({ id: category.id, name: categoryName(category, locale) }));
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5">
      <ShopHeader shop={shop} design={design} />
      {deliversHere ? null : (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg bg-awning-soft p-4 text-awning-ink"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} />
          <div>
            <p className="font-semibold">{t("shop.outOfArea")}</p>
            <p className="text-sm">{t("shop.outOfAreaHint")}</p>
          </div>
        </div>
      )}
      {shop.is_live && shop.products.some((product) => product.is_favourite) ? (
        <section className="flex flex-col gap-3">
          <SectionHeader title={t("shop.picks")} />
          <ProductRail
            products={shop.products.filter((product) => product.is_favourite)}
            label={t("shop.picks")}
            showShop={false}
          />
        </section>
      ) : null}
      {shop.is_live && shop.products.length > 0 ? (
        <ShopShelf
          products={shop.products}
          categories={aisles}
          shopName={shop.name}
          openId={first(query.p)}
        />
      ) : (
        <EmptyState
          icon={PackageSearch}
          title={shop.is_live ? t("shop.empty") : t("shop.notLive")}
          description={shop.is_live ? t("shop.emptyHint") : undefined}
        />
      )}
      <ShopReviews reviews={shop.reviews} rating={shop.rating} count={shop.rating_count} />
      <BackToTop />
      <CustomerCartBar />
    </div>
  );
}

export function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// ------------------------------------------------------------------------------------------------
// Cart
// ------------------------------------------------------------------------------------------------

async function CartContent() {
  await connection();
  await requireRole("customer", "/cart");
  const [shops, addresses, zones, location, platform] = await Promise.all([
    getNearbyShops(),
    getMyAddresses(),
    getDeliveryZones(),
    getCustomerLocation(),
    getPlatform(),
  ]);
  return (
    <CartView
      orderingOpen={orderingState(platform, "customer", new Date()).open}
      shops={shops}
      addresses={addresses}
      zones={zones}
      selectedAddressId={location?.addressId ?? null}
    />
  );
}

export function CustomerCartPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CartContent />
    </Suspense>
  );
}

// ------------------------------------------------------------------------------------------------
// Saved items
// ------------------------------------------------------------------------------------------------

async function SavedContent() {
  await connection();
  await requireRole("customer", "/saved");
  const [t, products] = await Promise.all([
    getTranslations("storefront.saved"),
    getSavedProducts(),
  ]);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5">
      <header>
        <h1 className="font-heading text-2xl font-bold text-ink lg:text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted">{t("hint")}</p>
      </header>
      {products.length === 0 ? (
        <EmptyState
          icon={Heart}
          title={t("empty")}
          description={t("emptyHint")}
          action={
            <Link href="/" className={buttonVariants({ size: "lg" })}>
              {t("browse")}
            </Link>
          }
        />
      ) : (
        <ProductGrid products={products} />
      )}
      <CustomerCartBar />
    </div>
  );
}

/** Products the shopper saved with the heart, to order again in one tap. */
export function SavedPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SavedContent />
    </Suspense>
  );
}
