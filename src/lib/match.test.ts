import { describe, expect, it } from "vitest";
import { bestFirst, fit } from "./match";

const options = [
  { value: "1", label: "Water", hint: "Category" },
  { value: "2", label: "Ariel", hint: "Brand" },
  { value: "3", label: "Tapal Danedar Tea", hint: "Product" },
  { value: "4", label: "Tea & Coffee", hint: "Category" },
  { value: "5", label: "Steam iron", hint: "Product" },
];

describe("finding an option by typing", () => {
  it("wants the typed letters as they are, not scattered through the name", () => {
    expect(bestFirst(options, "tea").map((option) => option.label)).toEqual([
      "Tea & Coffee",
      "Tapal Danedar Tea",
      "Steam iron",
    ]);
    expect(fit("madina", "Team")).toBe(0);
  });

  it("takes words in any order, from the name and from the line under it", () => {
    expect(bestFirst(options, "category tea").map((option) => option.value)).toEqual(["4"]);
    expect(bestFirst(options, "  TEA  tapal ").map((option) => option.value)).toEqual(["3"]);
  });

  it("shows everything in its own order until something is typed", () => {
    expect(bestFirst(options, "  ")).toBe(options);
  });

  it("finds Urdu names too", () => {
    expect(fit("چائے", "چائے اور کافی")).toBe(4);
  });
});
