import { describe, expect, it } from "vitest";
import type { AdminArea } from "../core/areas";
import { feeFor, inherited, type Terms } from "./fees";

const defaults: Terms = { fee: 5000, freeAbove: 150000, minOrder: 30000, eta: 45 };
const area = (own: Partial<AdminArea>): AdminArea => ({
  id: "a",
  parent_id: null,
  kind: "zone",
  name: "Qasimabad",
  name_ur: null,
  city: "Hyderabad",
  center_lat: null,
  center_lng: null,
  radius_m: null,
  is_active: true,
  sort_order: 0,
  delivery_fee_paisa: null,
  free_delivery_above_paisa: null,
  min_order_paisa: null,
  eta_minutes: null,
  delivery_paused: false,
  pause_reason: null,
  dukans: 0,
  live: 0,
  ...own,
});

describe("delivery terms of an area", () => {
  it("uses its own number, then the city's, then the default", () => {
    const city = area({ kind: "city", delivery_fee_paisa: 6000, eta_minutes: 60 });
    const { terms, from } = inherited(area({ delivery_fee_paisa: 0 }), city, defaults);
    expect(terms).toEqual({ fee: 0, freeAbove: 150000, minOrder: 30000, eta: 60 });
    expect(from.fee).toBe(6000);
  });

  it("charges the fee until the free amount, and always when nothing is free", () => {
    expect(feeFor(149900, defaults)).toBe(5000);
    expect(feeFor(150000, defaults)).toBe(0);
    expect(feeFor(9_000_000, { ...defaults, freeAbove: 0 })).toBe(5000);
  });
});
