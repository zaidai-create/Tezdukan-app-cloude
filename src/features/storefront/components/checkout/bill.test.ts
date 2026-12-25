import { describe, expect, it } from "vitest";
import type { CouponOffer } from "@/features/customer-orders/schemas";
import type { CartLine } from "../../cart-store";
import type { NearbyShop } from "../../schemas";
import { billFor, changeNotesFor, groupByShop } from "./bill";

const line = (overrides: Partial<CartLine>): CartLine => ({
  id: crypto.randomUUID(),
  shopId: "00000000-0000-4000-8000-000000000001",
  shopName: "Kiryana",
  shopSlug: "kiryana",
  name: "Chai",
  packSize: null,
  pricePaisa: 10000,
  mrpPaisa: null,
  imagePath: null,
  quantity: 1,
  ...overrides,
});

const shop = (overrides: Partial<NearbyShop>) =>
  ({
    delivery_fee_paisa: 5000,
    free_delivery_above_paisa: 100000,
    min_order_paisa: 30000,
    ...overrides,
  }) as NearbyShop;

describe("billFor", () => {
  it("adds the delivery fee below the free-delivery line and counts MRP savings", () => {
    const [group] = groupByShop([line({ pricePaisa: 17000, mrpPaisa: 18000, quantity: 2 })]);
    if (!group) throw new Error("no group");
    const bill = billFor(group, shop({}));
    expect(bill).toMatchObject({
      itemTotal: 34000,
      mrpTotal: 36000,
      fee: 5000,
      usualFee: 5000,
      savings: 2000,
      short: 0,
      total: 39000,
    });
  });

  it("waives delivery above the line and counts the waived fee as saved", () => {
    const [group] = groupByShop([line({ pricePaisa: 60000, quantity: 2 })]);
    if (!group) throw new Error("no group");
    const bill = billFor(group, shop({}));
    expect(bill.fee).toBe(0);
    expect(bill.savings).toBe(5000);
    expect(bill.total).toBe(120000);
  });

  it("says how much is missing to reach the minimum", () => {
    const [group] = groupByShop([line({ pricePaisa: 20000 })]);
    if (!group) throw new Error("no group");
    expect(billFor(group, shop({})).short).toBe(10000);
  });
});

describe("changeNotesFor", () => {
  it("offers only notes larger than the bill", () => {
    expect(changeNotesFor(44000)).toEqual([500, 1000, 5000]);
    expect(changeNotesFor(50000)).toEqual([1000, 5000]);
    expect(changeNotesFor(120000)).toEqual([5000]);
    expect(changeNotesFor(600000)).toEqual([]);
  });
});

describe("a coupon on the bill", () => {
  const offer = (overrides: Partial<CouponOffer>): CouponOffer => ({
    code: "EID50",
    title: "Rs 50 off",
    title_ur: null,
    kind: "amount",
    percent: null,
    amount_paisa: 5000,
    max_discount_paisa: null,
    min_order_paisa: 0,
    ends_at: null,
    discount_paisa: 0,
    error: null,
    ...overrides,
  });
  const bill = (pricePaisa: number, coupon: CouponOffer) => {
    const [group] = groupByShop([line({ pricePaisa })]);
    if (!group) throw new Error("no group");
    return billFor(group, shop({}), coupon);
  };

  it("takes a fixed amount off, never more than the goods", () => {
    expect(bill(40000, offer({}))).toMatchObject({ discount: 5000, total: 40000 });
    expect(bill(3000, offer({})).discount).toBe(3000);
  });

  it("takes a percentage in whole rupees, up to its cap", () => {
    const percent = offer({ kind: "percent", percent: 10, amount_paisa: null });
    expect(bill(45550, percent).discount).toBe(4500);
    expect(bill(45550, { ...percent, max_discount_paisa: 2000 }).discount).toBe(2000);
  });

  it("covers the delivery fee, and nothing when delivery is already free", () => {
    const delivery = offer({ kind: "free_delivery", amount_paisa: null });
    expect(bill(40000, delivery)).toMatchObject({ discount: 5000, total: 40000 });
    expect(bill(100000, delivery)).toMatchObject({ discount: 0, total: 100000 });
  });

  it("waits until the bill reaches the coupon's minimum", () => {
    expect(bill(40000, offer({ min_order_paisa: 50000 })).discount).toBe(0);
  });
});

describe("a busy time", () => {
  it("says how much of the fee is only for now", () => {
    const [group] = groupByShop([line({ pricePaisa: 40000 })]);
    if (!group) throw new Error("no group");
    const busy = shop({ delivery_fee_paisa: 7000, rush_fee_paisa: 2000 });
    expect(billFor(group, busy)).toMatchObject({ fee: 7000, rushFee: 2000, total: 47000 });
    expect(billFor(group, shop({})).rushFee).toBe(0);
  });

  it("says nothing when delivery is free anyway", () => {
    const [group] = groupByShop([line({ pricePaisa: 100000 })]);
    if (!group) throw new Error("no group");
    expect(billFor(group, shop({ rush_fee_paisa: 2000 })).rushFee).toBe(0);
  });
});
