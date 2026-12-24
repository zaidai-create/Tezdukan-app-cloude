import { describe, expect, it } from "vitest";
import { daysUntil, dueState, momentIn, morningIn } from "./due";

// 24 December 2026, 23:30 in Pakistan: still the 24th there, though the clock in London says 18:30.
const now = Date.parse("2026-12-24T18:30:00Z");

describe("when a follow-up is due", () => {
  it("goes by the day in Pakistan, not by hours", () => {
    expect(dueState("2026-12-24T06:00:00Z", now)).toBe("today");
    expect(dueState("2026-12-23T18:30:00Z", now)).toBe("late");
    // Half past midnight on the 25th in Pakistan.
    expect(dueState("2026-12-24T19:30:00Z", now)).toBe("coming");
  });

  it("counts whole days", () => {
    expect(daysUntil("2026-12-24T19:30:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-20T10:00:00Z", now)).toBe(-4);
  });

  it("puts it at eleven in the morning", () => {
    expect(morningIn(1, now)).toBe("2026-12-25T11:00");
    expect(momentIn(3, now)).toBe("2026-12-27T06:00:00.000Z");
  });
});
