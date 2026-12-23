import { describe, expect, it } from "vitest";
import { overrideMessages } from "./messages";

const messages = { cart: { title: "Cart", empty: { title: "Empty" } } };

describe("overrideMessages", () => {
  it("changes only texts that exist, and leaves the original alone", () => {
    const out = overrideMessages(messages, {
      "cart.title": "Basket",
      "cart.empty": "no",
      "cart.nothing": "no",
      "__proto__.polluted": "no",
      "cart.empty.title": "  ",
    });
    expect(out).toEqual({ cart: { title: "Basket", empty: { title: "Empty" } } });
    expect(messages.cart.title).toBe("Cart");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
