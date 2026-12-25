/**
 * Files for Excel and Google Sheets. Text that a spreadsheet would run as a formula is written
 * so that it stays text: names and notes are typed by people we do not know.
 */
export type Cell = string | number | boolean | null | undefined;

const looksLikeFormula = /^[=+\-@\t\r]/;

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = looksLikeFormula.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The mark at the start tells Excel the file is UTF-8; without it Urdu names turn to noise. */
export function toCsv(rows: readonly (readonly Cell[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** Paisa as a plain number of rupees, so a column can be added up. */
export const rupees = (paisa: number): number => Math.round(paisa) / 100;
