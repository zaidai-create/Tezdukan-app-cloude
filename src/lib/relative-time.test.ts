import { describe, expect, it } from "vitest";
import { relativeTime } from "./relative-time";

const now = new Date("2026-12-24T12:00:00Z");
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);

describe("relativeTime", () => {
  it("uses the largest unit that fits", () => {
    expect(relativeTime(at(0), now)).toEqual({ side: "now" });
    expect(relativeTime(at(-10), now)).toEqual({ side: "past", unit: "seconds", count: 10 });
    expect(relativeTime(at(-150), now)).toEqual({ side: "past", unit: "minutes", count: 3 });
    expect(relativeTime(at(-2 * 86_400), now)).toMatchObject({ unit: "days", count: 2 });
    expect(relativeTime(at(-400 * 86_400), now)).toMatchObject({ unit: "years", count: 1 });
  });
  it("knows times to come", () => {
    expect(relativeTime(at(3 * 3600), now)).toEqual({ side: "future", unit: "hours", count: 3 });
  });
});
