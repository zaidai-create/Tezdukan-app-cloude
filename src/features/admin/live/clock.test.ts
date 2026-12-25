import { describe, expect, it } from "vitest";
import { readClock, waitOf, worstOf } from "./clock";

const at = (time: string) => Date.parse(`2026-12-24T${time}:00+05:00`);
const clock = { since: "2026-12-24T18:00:00+05:00", due: "2026-12-24T18:10:00+05:00" };

describe("readClock", () => {
  it("counts down while there is time", () => {
    expect(readClock(clock, at("18:03"))).toEqual({ state: "calm", used: 0.3, minutes: 7 });
    expect(readClock(clock, at("18:08"))).toMatchObject({ state: "soon", minutes: 2 });
  });
  it("counts up once the time is over, and never says zero", () => {
    expect(readClock(clock, at("18:10"))).toEqual({ state: "late", used: 1, minutes: 1 });
    expect(readClock(clock, at("18:25"))).toMatchObject({ state: "late", minutes: 15 });
  });
  it("waits for a dukan that is still closed", () => {
    expect(readClock(clock, at("17:00"))).toMatchObject({ state: "asleep", used: 0 });
  });
});

describe("waitOf", () => {
  it("moves from minutes to hours to days", () => {
    expect(waitOf(119)).toEqual({ unit: "minutes", value: 119 });
    expect(waitOf(150)).toEqual({ unit: "hours", value: 2 });
    expect(waitOf(3 * 24 * 60 + 5)).toEqual({ unit: "days", value: 3 });
  });
});

describe("worstOf", () => {
  it("lets the late one speak", () => {
    expect(worstOf(["calm", "late", "soon"])).toBe("late");
    expect(worstOf([])).toBe("asleep");
  });
});
