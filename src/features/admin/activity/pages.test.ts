import { describe, expect, it } from "vitest";
import { ASKED, LINES, pageOfLines } from "./pages";

const at = (minute: number) =>
  `2026-12-24T${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00Z`;
/** Newest first, one a minute. */
const log = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: index, created_at: at(600 - index) }));

describe("a page of the log", () => {
  it("shows a short log whole, with nothing older", () => {
    expect(pageOfLines(log(5))).toEqual({ lines: log(5), before: null });
    expect(pageOfLines(log(LINES)).before).toBeNull();
    expect(pageOfLines([])).toEqual({ lines: [], before: null });
  });

  it("ends a long one after a page, and says where the next starts", () => {
    const { lines, before } = pageOfLines(log(ASKED));
    expect(lines).toHaveLength(LINES);
    expect(before).toBe(at(600 - (LINES - 1)));
  });

  it("does not cut through lines of the same moment", () => {
    const lines = log(ASKED).map((line, index) =>
      index >= LINES - 2 && index < LINES + 3 ? { ...line, created_at: at(500) } : line,
    );
    const page = pageOfLines(lines);
    expect(page.lines).toHaveLength(LINES + 3);
    expect(page.before).toBe(at(500));
  });
});
