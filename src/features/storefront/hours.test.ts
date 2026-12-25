import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/en.json";
import { hoursLine, isOpenNow, shopHoursSchema, takesOrdersNow, type ShopHours } from "./hours";

const t = createTranslator({ locale: "en", messages, namespace: "storefront.hours" });
const say = (hours: ShopHours) => hoursLine(t as never, hours);

describe("opening hours", () => {
  it("says when an open dukan closes, and nothing when it never does", () => {
    expect(say({ open: true, until: "23:00", accepts: true })).toBe("Open until 11 pm");
    expect(say({ open: true, until: null, accepts: true })).toBeNull();
    expect(say(null)).toBeNull();
  });

  it("says when a closed dukan opens: today, tomorrow or on a named day", () => {
    const closed = { open: false, opens: "08:30", accepts: true } as const;
    expect(say({ ...closed, day: "mon", in_days: 0 })).toBe("Closed · opens 8:30 am");
    expect(say({ ...closed, day: "tue", in_days: 1 })).toBe("Closed · opens 8:30 am tomorrow");
    expect(say({ ...closed, day: "fri", in_days: 4 })).toBe("Closed · opens Friday 8:30 am");
    expect(say({ open: false, accepts: true })).toBe("Closed right now");
  });

  it("takes orders while closed only when the dukan allows it", () => {
    const shop = (hours: ShopHours, is_live = true) => ({ is_live, hours });
    expect(takesOrdersNow(shop(null))).toBe(true);
    expect(takesOrdersNow(shop({ open: false, accepts: true }))).toBe(true);
    expect(takesOrdersNow(shop({ open: false, accepts: false }))).toBe(false);
    expect(takesOrdersNow(shop({ open: true, accepts: false }))).toBe(true);
    expect(isOpenNow(shop({ open: false, accepts: true }))).toBe(false);
    expect(isOpenNow(shop(null, false))).toBe(false);
  });

  it("treats anything it cannot read as no hours", () => {
    expect(shopHoursSchema.parse(undefined)).toBeNull();
    expect(shopHoursSchema.parse({ open: "yes" })).toBeNull();
    expect(shopHoursSchema.parse({ open: true })).toEqual({ open: true, accepts: true });
  });
});
