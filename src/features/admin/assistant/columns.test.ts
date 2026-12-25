import { describe, expect, it } from "vitest";
import { homeSectionIds } from "@/lib/platform/schema";
import {
  BadValue,
  changeable,
  columnOf,
  describeColumn,
  fromColumn,
  nameOf,
  readChanges,
} from "./columns";
import { Veil } from "./veil";

const id = "22222222-2222-4222-8222-222222222222";
const shop = changeable.shop ?? [];

describe("what Tez can change", () => {
  it("speaks in rupees, percent, kilometres and short names", () => {
    const names = shop.map(nameOf);
    expect(names).toContain("delivery_fee_rupees");
    expect(names).toContain("commission_percent");
    expect(names).toContain("delivery_radius_km");
    expect(names).toContain("area");
    expect(names.join(" ")).not.toMatch(/paisa|bps|_id\b/);
  });

  it("gives every field of a record its own name", () => {
    for (const columns of Object.values(changeable)) {
      const names = columns.map(nameOf);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("sorts a dukan's fields into its three rows", () => {
    const veil = new Veil();
    const area = veil.ref("area", id, "Latifabad");
    const rows = readChanges(
      shop,
      [
        { field: "delivery_fee_rupees", value: "Rs 40" },
        { field: "commission_percent", value: "5.5%" },
        { field: "is_live", value: "true" },
        { field: "area", value: area },
        { field: "delivery_radius_km", value: "2.5" },
        { field: "min_order_rupees", value: "null" },
      ],
      veil,
    );
    expect(Object.fromEntries(rows)).toEqual({
      terms: { delivery_fee_paisa: 4000, commission_bps: 550, min_order_paisa: null },
      storefront: { is_live: true, delivery_radius_m: 2500 },
      shop: { area_id: id },
    });
  });

  it("puts real words back into what is saved", () => {
    const veil = new Veil();
    const phone = veil.hide("0300 1234567");
    const rows = readChanges(
      shop,
      [
        { field: "phone", value: phone },
        { field: "announcement", value: `Call ${phone}` },
      ],
      veil,
    );
    expect(rows.get("shop")).toEqual({ phone: "+923001234567" });
    expect(rows.get("storefront")).toEqual({ announcement: "Call 0300 1234567" });
  });

  it("tells the model what is wrong", () => {
    const veil = new Veil();
    const change = (field: string, value: string) => () =>
      readChanges(shop, [{ field, value }], veil);
    expect(change("owner", "x")).toThrow(/not a field here/);
    expect(change("tier", "diamond")).toThrow(/silver, gold, platinum/);
    expect(change("is_live", "maybe")).toThrow(BadValue);
    expect(change("delivery_fee_rupees", "cheap")).toThrow(/a number/);
    expect(change("area", "area_9")).toThrow(/look it up first/);
    expect(() => readChanges(shop, [], veil)).toThrow(BadValue);
  });

  it("reads a moment as a Pakistani clock, and writes it so", () => {
    const [starts] = (changeable.coupon ?? []).filter((item) => item.column === "starts_at");
    expect(starts).toBeDefined();
    if (!starts) return;
    const rows = readChanges(
      [starts],
      [{ field: "starts_at", value: "2026-12-31T21:00" }],
      new Veil(),
    );
    expect(rows.get("coupon")).toEqual({ starts_at: "2026-12-31T16:00:00.000Z" });
    expect(fromColumn(starts, "2026-12-31T16:00:00.000Z")).toBe("2026-12-31T21:00");
  });

  it("wants every part of the home screen named", () => {
    const column = columnOf({ kind: "sections", name: "sections", label: "", options: [] });
    if (!column) throw new Error("no column");
    const value = homeSectionIds.map((part) => (part === "deals" ? `-${part}` : part)).join(", ");
    const rows = readChanges([column], [{ field: "sections", value }], new Veil());
    expect(rows.get("setting")?.sections).toContainEqual({ id: "deals", on: false });
    expect(() =>
      readChanges([column], [{ field: "sections", value: "banners" }], new Veil()),
    ).toThrow(/every part/);
  });

  it("describes a field in one line", () => {
    expect(shop.filter((item) => item.column === "tier").map(describeColumn)).toEqual([
      "tier (silver|gold|platinum)",
    ]);
  });
});
