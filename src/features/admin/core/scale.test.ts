import { describe, expect, it } from "vitest";
import { cleanTop, compact, linePath } from "./scale";

describe("chart scale", () => {
  it("tops an axis with a round number", () => {
    expect(cleanTop(0)).toBe(4);
    expect(cleanTop(1)).toBe(2);
    expect(cleanTop(3)).toBe(4);
    expect(cleanTop(73_485)).toBe(100_000);
    expect(cleanTop(20_000)).toBe(20_000);
  });

  it("shortens only big numbers", () => {
    expect(compact(0)).toBe("0");
    expect(compact(2_500)).toBe("2,500");
    expect(compact(12_500)).toBe("12.5K");
    expect(compact(2_000_000)).toBe("2M");
  });

  it("draws a line from the start to the end of its box", () => {
    expect(linePath([0, 5, 10], 20, 10)).toBe("M0 10 L10 5 L20 0");
    expect(linePath([0, 0], 20, 10)).toBe("M0 10 L20 10");
    expect(linePath([4], 20, 10)).toBe("");
  });
});
