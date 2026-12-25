import { type Table, tidy } from "./table";

/**
 * Reads the first sheet of an Excel file (.xlsx) in the browser. Such a file is a zip of small
 * XML files; only the words and numbers in the cells matter here, so no library is needed.
 */

/** Unpacked, a file may be this big. A small zip can hide gigabytes. */
const MOST_BYTES = 80 * 1024 * 1024;

export class UnreadableFile extends Error {
  constructor(readonly why: "old" | "broken" | "big") {
    super(why);
  }
}

type Entry = { method: number; start: number; size: number };

/** The list of files at the end of the zip. */
function entriesOf(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new UnreadableFile("broken");
  const entries = new Map<string, Entry>();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new UnreadableFile("broken");
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      // The name and extras of the local header may be longer than the ones in this list.
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

async function unpack(packed: Uint8Array, method: number, room: { left: number }): Promise<string> {
  if (method !== 0 && method !== 8) throw new UnreadableFile("broken");
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(new Uint8Array(packed));
      controller.close();
    },
  });
  const reader = (
    method === 0 ? stream : stream.pipeThrough(new DecompressionStream("deflate-raw"))
  ).getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    room.left -= value.length;
    if (room.left < 0) {
      void reader.cancel();
      throw new UnreadableFile("big");
    }
    text += decoder.decode(value, { stream: true });
  }
}

const names: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (xml: string): string =>
  xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, number, name) => {
    if (name) return names[name] ?? whole;
    const code = hex ? Number.parseInt(hex, 16) : Number(number);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

const attribute = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : plain(found);
};

/** The words of a cell; the reading aid some languages write above them is left out. */
const wordsOf = (xml: string): string =>
  [
    ...xml
      .replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "")
      .matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g),
  ]
    .map((match) => plain(match[1] ?? ""))
    .join("");

/** Excel keeps 17 digits ("1234.5600000000001") and long numbers as 8.96E+12; people see neither. */
export function numberText(raw: string): string {
  if (/^-?\d{1,15}$/.test(raw)) return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  const short = Number(value.toPrecision(15));
  return Number.isInteger(short) && Math.abs(short) < 1e21
    ? BigInt(short).toString()
    : String(short);
}

/** "AB12" → 27: the place of a cell in its row. */
const columnOf = (place: string): number => {
  let column = 0;
  for (const letter of /^[A-Z]+/.exec(place)?.[0] ?? "") {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return column - 1;
};

/** The first sheet that is not hidden. */
function firstSheet(workbook: string, links: string): string {
  const sheets = [...workbook.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map(
    (match) => match[1] ?? "",
  );
  const sheet = sheets.find((tag) => !attribute(tag, "state")) ?? sheets[0];
  const id = sheet && /\sr:id="([^"]*)"/.exec(` ${sheet}`)?.[1];
  const link = [...links.matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)]
    .map((match) => match[1] ?? "")
    .find((tag) => attribute(tag, "Id") === id);
  const target = link ? (attribute(link, "Target") ?? "") : "worksheets/sheet1.xml";
  return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
}

export async function readXlsx(bytes: Uint8Array): Promise<Table> {
  // The older .xls, and an .xlsx with a password, start with these bytes instead of "PK".
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new UnreadableFile("old");
  const entries = entriesOf(bytes);
  const room = { left: MOST_BYTES };
  const read = async (name: string) => {
    const entry = entries.get(name);
    if (!entry) return "";
    return unpack(bytes.subarray(entry.start, entry.start + entry.size), entry.method, room);
  };
  const [workbook, links] = [
    await read("xl/workbook.xml"),
    await read("xl/_rels/workbook.xml.rels"),
  ];
  const sheet = await read(firstSheet(workbook, links));
  if (!sheet) throw new UnreadableFile("broken");
  const shared = [
    ...(await read("xl/sharedStrings.xml")).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g),
  ].map((match) => wordsOf(match[1] ?? ""));

  const table: Table = [];
  for (const line of sheet.matchAll(
    /<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g,
  )) {
    // Empty rows are not in the file: the row's own number keeps the others in their place.
    const number = Number(attribute(line[1] ?? "", "r")) || table.length + 1;
    if (number > 200_000) throw new UnreadableFile("big");
    while (table.length < number - 1) table.push([]);
    const row: string[] = [];
    for (const cell of (line[2] ?? "").matchAll(
      /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
    )) {
      const tag = cell[1] ?? "";
      const inside = cell[2] ?? "";
      const place = attribute(tag, "r");
      const column = place ? columnOf(place) : row.length;
      if (column < 0 || column > 500) continue;
      const type = attribute(tag, "t") ?? "n";
      const value = plain(
        /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inside)?.[1] ?? "",
      );
      while (row.length < column) row.push("");
      row[column] = tidy(
        type === "s"
          ? (shared[Number(value)] ?? "")
          : type === "inlineStr"
            ? wordsOf(inside)
            : type === "b"
              ? value === "1"
                ? "yes"
                : "no"
              : type === "e"
                ? ""
                : type === "n" && value !== ""
                  ? numberText(value)
                  : value,
      );
    }
    table[number - 1] = row;
  }
  return table;
}
