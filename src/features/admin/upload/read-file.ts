import { decodeText, parseText, type Table } from "./table";
import { readXlsx, UnreadableFile } from "./xlsx";

const MOST_BYTES = 12 * 1024 * 1024;

/** Why a file could not be used (messages: admin.upload.files). */
export type FileProblem = "old" | "broken" | "big" | "nothing";

export async function readFile(
  file: File,
): Promise<{ ok: true; table: Table } | { ok: false; why: FileProblem }> {
  if (file.size > MOST_BYTES) return { ok: false, why: "big" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const packed = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const older = bytes[0] === 0xd0 && bytes[1] === 0xcf;
    const table = packed || older ? await readXlsx(bytes) : parseText(decodeText(bytes));
    return { ok: true, table };
  } catch (error) {
    return { ok: false, why: error instanceof UnreadableFile ? error.why : "broken" };
  }
}
