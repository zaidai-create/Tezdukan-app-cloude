import { describe, expect, it } from "vitest";
import { csvCell, rupees, toCsv } from "./csv";

describe("csv", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell("Tea, 190g")).toBe('"Tea, 190g"');
    expect(csvCell('12" pan')).toBe('"12"" pan"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });

  it("never lets a name run as a formula, and leaves numbers alone", () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("+923001234567")).toBe("'+923001234567");
    expect(csvCell(-500)).toBe("-500");
  });

  it("writes nothing for nothing", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("starts with the mark Excel needs for Urdu and ends every line", () => {
    expect(
      toCsv([
        ["نام", "Rs"],
        ["چائے", 12.5],
      ]),
    ).toBe("\uFEFFنام,Rs\r\nچائے,12.5\r\n");
    expect(rupees(125_050)).toBe(1250.5);
  });
});
