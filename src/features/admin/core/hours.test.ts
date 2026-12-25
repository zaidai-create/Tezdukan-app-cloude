import { describe, expect, it } from "vitest";
import { hoursToLines, linesToHours, modeOf, readDay, setDay, slotsLabel, weekOf } from "./hours";

const day = { open: "08:00", close: "23:00" };

describe("a week of opening hours", () => {
  it("is empty when the dukan is always open", () => {
    expect(hoursToLines({})).toEqual([]);
    expect(hoursToLines(null)).toEqual([]);
    expect(linesToHours([])).toEqual({});
    expect(modeOf([])).toBe("always");
  });

  it("goes from the database to the form and back", () => {
    const week = { mon: [day], fri: [day, { open: "23:30", close: "24:00" }] };
    const lines = hoursToLines(week);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe("mon 08:00-23:00");
    expect(lines[1]).toBe("tue");
    expect(modeOf(lines)).toBe("each");
    expect(linesToHours(lines)).toEqual({
      mon: [day],
      tue: [],
      wed: [],
      thu: [],
      fri: [day, { open: "23:30", close: "00:00" }],
      sat: [],
      sun: [],
    });
  });

  it("knows when every day is the same", () => {
    const lines = weekOf([day]);
    expect(modeOf(lines)).toBe("same");
    expect(modeOf(setDay(lines, "fri", []))).toBe("each");
    expect(readDay(setDay(lines, "fri", [])[4])).toEqual([]);
  });

  it("refuses a day with a time missing", () => {
    expect(linesToHours(weekOf([{ open: "08:00", close: "" }]))).toBeNull();
    expect(linesToHours(["funday 08:00-09:00"])).toBeNull();
  });

  it("reads like a sign on the door", () => {
    expect(slotsLabel([day, { open: "14:30", close: "00:00" }])).toBe(
      "8 am – 11 pm, 2:30 pm – 12 am",
    );
  });
});
