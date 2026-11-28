"use client";

import { cn } from "cn";
import { PackageSearch, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState } from "@/components/states/empty-state";
import type { StorefrontProduct } from "../schemas";
import { ProductGrid } from "./product-grid";

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

/** Every word typed must appear in the product's name (English or Urdu), brand or size. */
function matches(product: StorefrontProduct, words: string[]): boolean {
  const haystack = fold(
    [product.name, product.name_ur, product.brand_name, product.pack_size_label]
      .filter(Boolean)
      .join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

/**
 * One dukan's products with a search box and its own aisle chips: "All" and each category the
 * dukan stocks. Searching and filtering happen on the phone, so both are instant.
 */
export function ShopShelf({
  products,
  categories,
  shopName,
  openId,
}: {
  products: StorefrontProduct[];
  /** Categories this dukan has products in, already named in the shopper's language. */
  categories: { id: string; name: string }[];
  shopName: string;
  openId?: string;
}) {
  const t = useTranslations("storefront");
  const [aisle, setAisle] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = products.filter(
    (product) =>
      (aisle === null || product.category_id === aisle) &&
      (words.length === 0 || matches(product, words)),
  );
  const chip = (active: boolean) =>
    cn(
      "relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors after:absolute after:inset-x-0 after:-inset-y-1",
      active
        ? "border-primary bg-primary-soft text-primary-strong"
        : "border-border bg-surface text-ink",
    );
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-heading text-lg font-bold text-ink lg:text-xl">{t("shop.products")}</h2>
      {products.length > 8 ? (
        <label className="relative flex items-center">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-4 size-5 text-muted"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("shop.searchIn", { shop: shopName })}
            aria-label={t("shop.searchIn", { shop: shopName })}
            enterKeyHint="search"
            className="h-12 w-full rounded-full border border-border bg-surface ps-12 pe-12 text-base text-ink shadow-card outline-none placeholder:text-muted focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("shop.clearSearch")}
              className="absolute end-1 flex size-10 items-center justify-center rounded-full text-muted"
            >
              <X aria-hidden className="size-5" strokeWidth={1.75} />
            </button>
          ) : null}
        </label>
      ) : null}
      {categories.length > 1 ? (
        <div
          role="group"
          aria-label={t("categories.title")}
          className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1"
        >
          <button
            type="button"
            aria-pressed={aisle === null}
            onClick={() => setAisle(null)}
            className={chip(aisle === null)}
          >
            {t("categories.all")}
            <span className="num text-xs opacity-70">{products.length}</span>
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              aria-pressed={aisle === category.id}
              onClick={() => setAisle(category.id)}
              className={chip(aisle === category.id)}
            >
              {category.name}
            </button>
          ))}
        </div>
      ) : null}
      {shown.length > 0 ? (
        <ProductGrid products={shown} showShop={false} openId={openId} />
      ) : (
        <EmptyState
          icon={PackageSearch}
          title={
            words.length > 0 ? t("shop.noMatch", { query: query.trim() }) : t("categories.empty")
          }
          awning={false}
        />
      )}
    </section>
  );
}
