import { describe, expect, it } from "vitest";
import { overrideMessages, textAt } from "./messages";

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

describe("textAt", () => {
  it("reads one text, and nothing that is not a text", () => {
    expect(textAt(messages, "cart.empty.title")).toBe("Empty");
    expect(textAt(messages, "cart.empty")).toBeNull();
    expect(textAt(messages, "cart.title.more")).toBeNull();
    expect(textAt(messages, "constructor.name")).toBeNull();
  });
});
