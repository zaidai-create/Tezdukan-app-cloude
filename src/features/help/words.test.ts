import { describe, expect, it } from "vitest";
import { aloudFor, wordsFor } from "./words";

const all = { en: "Pay cash", ur: "نقد دیں", roman: "Cash dein" };
const english = { en: "Pay cash", ur: null, roman: null };

describe("help words", () => {
  it("shows each reader their own language", () => {
    expect(wordsFor("en", all)).toBe("Pay cash");
    expect(wordsFor("ur", all)).toBe("نقد دیں");
    expect(wordsFor("ur-Latn", all)).toBe("Cash dein");
    expect(wordsFor("sd", all)).toBe("نقد دیں");
  });

  it("falls back to English when a translation is missing", () => {
    expect(wordsFor("ur", english)).toBe("Pay cash");
    expect(wordsFor("ur-Latn", english)).toBe("Pay cash");
  });

  it("reads Roman Urdu readers the Urdu text", () => {
    expect(aloudFor("ur-Latn", all)).toEqual({ text: "نقد دیں", lang: "ur-PK" });
    expect(aloudFor("en", all)).toEqual({ text: "Pay cash", lang: "en-PK" });
    expect(aloudFor("ur", english)).toEqual({ text: "Pay cash", lang: "en-PK" });
  });
});
