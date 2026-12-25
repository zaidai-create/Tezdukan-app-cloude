import { describe, expect, it } from "vitest";
import { easyPin } from "./state";

describe("easyPin", () => {
  it("refuses what everybody tries first", () => {
    for (const pin of ["1111", "1212", "1122", "1221", "1234", "7890", "4321", "1998", "2580"]) {
      expect(easyPin(pin), pin).toBe(true);
    }
  });

  it("takes the others", () => {
    for (const pin of ["2749", "8351", "1357", "9014", "1123"]) {
      expect(easyPin(pin), pin).toBe(false);
    }
  });
});
