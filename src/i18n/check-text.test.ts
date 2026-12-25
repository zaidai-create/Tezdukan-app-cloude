import { describe, expect, it } from "vitest";
import { plainText, tryText } from "./check-text";

const orders = "{count, plural, one {# order} other {# orders}} for {name}";

describe("words the team rewrites", () => {
  it("accepts plain words and shows how they read", () => {
    expect(tryText("en", "Save", "Keep it")).toEqual({ problem: null, reads: "Keep it" });
    expect(tryText("ur", "Save", "محفوظ کریں")).toEqual({ problem: null, reads: "محفوظ کریں" });
  });

  it("keeps what the app fills in, or lets it go", () => {
    expect(tryText("en", orders, "{name} has {count, number}")).toEqual({
      problem: null,
      reads: "[name] has 3",
    });
    expect(tryText("en", orders, "Orders")).toEqual({ problem: null, reads: "Orders" });
    expect(tryText("en", orders, orders)).toEqual({ problem: null, reads: "3 orders for [name]" });
  });

  it("refuses a name the app does not know", () => {
    expect(tryText("en", "Hello {name}", "Hello {naam}")).toEqual({ problem: "unknown" });
    expect(tryText("en", "Save", "Save {name}")).toEqual({ problem: "unknown" });
  });

  it("refuses a mark that is not closed", () => {
    expect(tryText("en", "Hello {name}", "Hello {name")).toEqual({ problem: "broken" });
    expect(tryText("en", orders, "{count, plural, one {# order}")).toEqual({ problem: "broken" });
  });

  it("keeps links and other marks, and refuses new ones", () => {
    const original = "I agree to the <terms>terms</terms>.";
    expect(tryText("en", original, "Read the <terms>rules</terms>")).toEqual({
      problem: null,
      reads: "Read the rules",
    });
    expect(tryText("en", original, "I agree to the terms.")).toEqual({
      problem: null,
      reads: "I agree to the terms.",
    });
    expect(tryText("en", original, "Read the <rules>rules</rules>")).toEqual({
      problem: "unknown",
    });
  });

  it("reads plural rules out as a person would", () => {
    expect(plainText("en", orders)).toBe("3 orders for [name]");
    expect(plainText("en", "Cart")).toBe("Cart");
  });
});
