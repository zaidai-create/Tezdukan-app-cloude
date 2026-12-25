import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toCsv } from "../core/csv";
import { guessColumns, toRows } from "./columns";
import { decodeText, parseText } from "./table";
import { numberText, readXlsx, UnreadableFile } from "./xlsx";

/** A small zip, as Excel writes them. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), packed);
    list.push(central, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...list, end]));
}

describe("reading a file", () => {
  it("reads commas, semicolons and tabs, and what is between quotes", () => {
    expect(parseText('a,b\r\n"Tea, 190 g","12"" pan"\r\n')).toEqual([
      ["a", "b"],
      ["Tea, 190 g", '12" pan'],
    ]);
    expect(parseText("a;b\n1,5;2")).toEqual([
      ["a", "b"],
      ["1,5", "2"],
    ]);
    expect(parseText("a\tb\n1\t")).toEqual([
      ["a", "b"],
      ["1", ""],
    ]);
  });

  it("reads back the files the panel writes", () => {
    const rows = [
      ["نام", "Phone"],
      ["=HYPERLINK(1)", "+923001234567"],
    ];
    expect(parseText(toCsv(rows))).toEqual(rows);
  });

  it("knows the older ways Excel writes text", () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe("A");
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe("Café");
  });

  it("reads the first sheet of an Excel file, with its gaps", async () => {
    const table = await readXlsx(
      zip({
        "xl/workbook.xml":
          '<workbook><sheets><sheet name="Old" sheetId="1" state="hidden" r:id="rId1"/><sheet name="New" sheetId="2" r:id="rId2"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
        "xl/sharedStrings.xml":
          "<sst><si><t>Name</t></si><si><r><t>Surf </t></r><r><t>&amp; Soap</t></r></si></sst>",
        "xl/worksheets/sheet1.xml": "<worksheet/>",
        "xl/worksheets/sheet2.xml":
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Barcode</t></is></c></row>' +
          '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="4"/><c r="C3"><v>8.9610082001010E+12</v></c><c r="D3" t="b"><v>1</v></c></row></sheetData></worksheet>',
      }),
    );
    expect(table).toEqual([
      ["Name", "", "Barcode"],
      [],
      ["Surf & Soap", "", "8961008200101", "yes"],
    ]);
  });

  it("says when it cannot", async () => {
    await expect(readXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow(
      UnreadableFile,
    );
    await expect(readXlsx(new Uint8Array(40))).rejects.toThrow("broken");
  });

  it("shows numbers the way the sheet does", () => {
    expect(numberText("1234.5600000000001")).toBe("1234.56");
    expect(numberText("950")).toBe("950");
    expect(numberText("3.0012345670000000E+9")).toBe("3001234567");
  });
});

describe("what the rows say", () => {
  it("finds the columns by what stands above them", () => {
    expect(
      guessColumns("product", [
        "Name",
        "Printed price (Rs)",
        "Has a photo",
        "BAR-CODE",
        "Item name",
        "",
      ]),
    ).toEqual(["name", "mrp_paisa", null, "barcode", null, null]);
    expect(guessColumns("lead", ["Shop Name", "Mobile", "Ilaqa"], { area: "Ilaqa" })).toEqual([
      "name",
      "phone",
      "area",
    ]);
  });

  it("turns cells into values and leaves empty ones out", () => {
    const { rows, problems } = toRows(
      "product",
      parseText(
        'Name,Price,Category,Shown,Unit\nTapal Danedar,"Rs 1,250.50",Chai,no,gm\nLipton,,,,\n',
      ),
      ["name", "mrp_paisa", "category", "is_active", "net_unit"],
    );
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      {
        n: 2,
        category: "Chai",
        patch: { name: "Tapal Danedar", mrp_paisa: 125050, is_active: false, net_unit: "g" },
      },
      { n: 3, patch: { name: "Lipton" } },
    ]);
  });

  it("names what is wrong, and where", () => {
    const { rows, problems } = toRows(
      "product",
      parseText(
        "\nName,Price,Barcode\nA tea,ten,\n,20,\nB tea,30,8961008200101\nC tea,40,8961008200101\n",
      ),
      ["name", "mrp_paisa", "barcode"],
    );
    expect(rows.map((row) => row.n)).toEqual([5]);
    expect(problems).toEqual([
      { n: 3, name: "A tea", why: "value", field: "mrp_paisa", value: "ten" },
      { n: 4, name: null, why: "name" },
      { n: 6, name: "C tea", why: "twice", first: 5 },
    ]);
  });

  it("does not believe a barcode Excel has shortened", () => {
    const { rows, shortened } = toRows("product", parseText("Name,Barcode\nA tea,8.96101E+12\n"), [
      "name",
      "barcode",
    ]);
    expect(shortened).toBe(1);
    expect(rows[0]?.patch).toEqual({ name: "A tea" });
  });

  it("knows a dukan by its phone, however it is written", () => {
    const { rows, problems } = toRows(
      "lead",
      parseText(
        'Name,Phone,Tags\nBismillah,0300 1234567,"Big, Near"\nBismillah Store,3001234567,\n',
      ),
      ["name", "phone", "tags"],
    );
    expect(rows[0]?.patch.tags).toEqual(["Big", "Near"]);
    expect(problems).toEqual([{ n: 3, name: "Bismillah Store", why: "twice", first: 2 }]);
  });
});
