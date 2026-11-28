"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { useCustomerCart } from "../cart-store";
import { useBoughtTogether } from "../queries";
import type { StorefrontProduct } from "../schemas";
import { ProductTile } from "./product-tile";

/**
 * "Often bought together" on a product page: a row of what goes with it from the same dukan,
 * so it comes in the same delivery. When baskets back it up, one tap adds the product and its
 * top two partners (whatever is not in the cart yet), with Undo. Without basket data the row
 * is the dukan's best sellers and says so plainly, with no "often" claim and no bundle.
 */
export function BoughtTogether({
  product,
  blocked,
  onOpen,
}: {
  product: StorefrontProduct;
  /** The dukan does not deliver to the shopper: nothing to offer. */
  blocked: boolean;
  onOpen: (item: StorefrontProduct) => void;
}) {
  const tp = useTranslations("storefront.product");
  const tCommon = useTranslations("common");
  const { data } = useBoughtTogether(product.id);
  const lines = useCustomerCart((state) => state.lines);
  const setQuantity = useCustomerCart((state) => state.setQuantity);

  if (blocked || !data || data.items.length === 0) return null;
  const together = data.from_baskets > 0;
  const inCart = (item: StorefrontProduct) => lines.some((line) => line.id === item.id);
  const bundle = together
    ? [
        ...(product.in_stock && !inCart(product) ? [product] : []),
        ...data.items.slice(0, Math.min(2, data.from_baskets)).filter((item) => !inCart(item)),
      ]
    : [];
  const bundlePrice = formatRs(bundle.reduce((sum, item) => sum + item.selling_price_paisa, 0));
  const title = together ? tp("together") : tp("sameDelivery");

  const addBundle = () => {
    haptic("success");
    for (const item of bundle) setQuantity(item, 1);
    toast.success(tp("addedTogether", { count: bundle.length }), {
      action: {
        label: tCommon("undo"),
        onClick: () => {
          for (const item of bundle) setQuantity(item, 0);
        },
      },
    });
  };

  return (
    <section className="flex flex-col gap-3 pt-2">
      <div>
        <h3 className="font-heading text-lg font-bold text-ink">{title}</h3>
        <p className="text-sm text-muted">{tp("sameDeliveryHint", { shop: product.shop_name })}</p>
      </div>
      {/* relative: the tiles' stretched tap areas are clipped by this row too. */}
      <ul
        aria-label={title}
        className="relative -mx-4 flex snap-x scroll-px-4 [scrollbar-width:none] gap-2.5 overflow-x-auto px-4 pb-1"
      >
        {data.items.map((item) => (
          <li key={item.id} className="w-[29vw] max-w-32 min-w-26 shrink-0 snap-start">
            <ProductTile product={item} onOpen={() => onOpen(item)} />
          </li>
        ))}
      </ul>
      {bundle.length > 1 ? (
        <Button variant="soft" className="self-start" onClick={addBundle}>
          <Plus aria-hidden className="size-5" strokeWidth={1.75} />
          <span className="num">{tp("addAll", { count: bundle.length, price: bundlePrice })}</span>
        </Button>
      ) : null}
    </section>
  );
}
