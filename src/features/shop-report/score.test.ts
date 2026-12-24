import { describe, expect, it } from "vitest";
import { type Score, scoreParts, scoreWeights, shareOf, weakestPart } from "./score";

const perfect: Score = {
  orders: 10,
  delivered: 10,
  rejected: 0,
  missed: 0,
  dropped: 0,
  answer_minutes: 3,
  answer_share: 1,
  door_minutes: 40,
  time_share: 1,
  kept_share: 1,
  rating: 5,
  ratings: 4,
  score: 100,
  band: "good",
};

describe("a dukan's score", () => {
  it("is made of a hundred points", () => {
    expect(scoreParts.reduce((sum, part) => sum + scoreWeights[part], 0)).toBe(100);
  });
  it("counts five stars as everything and one star as nothing", () => {
    expect(shareOf(perfect, "stars")).toBe(1);
    expect(shareOf({ ...perfect, rating: 1 }, "stars")).toBe(0);
    expect(shareOf({ ...perfect, rating: null }, "stars")).toBeNull();
  });
  it("names the part that costs the most points, not the lowest share", () => {
    expect(weakestPart(perfect)).toBeNull();
    // 40 × 0.2 = 8 points against 15 × 0.4 = 6.
    expect(weakestPart({ ...perfect, kept_share: 0.8, answer_share: 0.6 })).toBe("kept");
    expect(weakestPart({ ...perfect, time_share: null, answer_share: 0.6 })).toBe("answer");
    expect(weakestPart({ ...perfect, kept_share: 0.96 })).toBeNull();
  });
});
