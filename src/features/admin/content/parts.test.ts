import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import { partOf, wordParts } from "./parts";

describe("parts of the app on the words page", () => {
  it("has every group of messages in exactly one part", () => {
    const named = Object.values(wordParts).flat();
    expect(new Set(named).size).toBe(named.length);
    expect([...named].sort()).toEqual(Object.keys(en).sort());
  });

  it("finds the part of a key", () => {
    expect(partOf("storefront.nearbyTitle")).toBe("customer");
    expect(partOf("admin.nav.items.team")).toBe("panel");
    expect(partOf("nothing.here")).toBeNull();
  });
});
