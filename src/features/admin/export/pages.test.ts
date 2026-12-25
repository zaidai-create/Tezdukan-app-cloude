import { describe, expect, it, vi } from "vitest";
import { everyPage, MOST, PAGE } from "./pages";

const list = (length: number) =>
  vi.fn(async (page: number, size: number) => ({
    total: length,
    rows: Array.from({ length }, (_, index) => index).slice((page - 1) * size, page * size),
  }));

describe("every page of a list", () => {
  it("stops at the end of a short one after one question", async () => {
    const get = list(3);
    expect(await everyPage(get)).toEqual({ rows: [0, 1, 2], total: 3 });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("reads all of a long one, each row once and in order", async () => {
    const { rows, total } = await everyPage(list(PAGE * 2 + 7));
    expect(total).toBe(PAGE * 2 + 7);
    expect(rows).toEqual(Array.from({ length: PAGE * 2 + 7 }, (_, index) => index));
  });

  it("ends when the last page is exactly full", async () => {
    const { rows, total } = await everyPage(list(PAGE));
    expect([rows.length, total]).toEqual([PAGE, PAGE]);
  });

  it("stops when the file is full, and still knows how many there were", async () => {
    const { rows, total } = await everyPage(list(MOST + 900));
    expect([rows.length, total]).toEqual([MOST, MOST + 900]);
  });
});
