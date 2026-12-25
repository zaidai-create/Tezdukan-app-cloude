import { expect, test } from "vitest";
import { lineAmount } from "./line.ts";

const line = { cartons: 10, pack_size: 48, loose_pieces: 0, rate_paisa: 7_500, rate_per: "piece" as const, discount_paisa: 0 };

test("a typed line is calculated in whole paisa", () => {
  expect(lineAmount(line)).toBe(3_600_000);
  expect(lineAmount({ ...line, loose_pieces: 6, discount_paisa: 100 })).toBe(3_644_900);
  expect(lineAmount({ ...line, rate_per: "carton", rate_paisa: 360_000 })).toBe(3_600_000);
});

test("nothing is guessed while a number is missing", () => {
  expect(lineAmount({ ...line, rate_paisa: null })).toBeNull();
  expect(lineAmount({ ...line, cartons: null })).toBeNull();
  expect(lineAmount({ ...line, pack_size: null })).toBeNull();
  expect(lineAmount({ ...line, rate_per: "carton", loose_pieces: 3 })).toBeNull();
});
