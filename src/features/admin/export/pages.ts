/** Rows asked for at a time; the lists give at most this many in one answer. */
export const PAGE = 500;
/** One file holds no more than this, and says so when it was cut. */
export const MOST = 20_000;

/** Turns the pages of a list until its end, or until the file is full. */
export async function everyPage<Row>(
  get: (page: number, size: number) => Promise<{ total: number; rows: Row[] }>,
): Promise<{ rows: Row[]; total: number }> {
  const rows: Row[] = [];
  let total = 0;
  for (let page = 1; rows.length < MOST; page += 1) {
    const answer = await get(page, PAGE);
    rows.push(...answer.rows);
    total = answer.total;
    if (answer.rows.length < PAGE) break;
  }
  return { rows: rows.slice(0, MOST), total: Math.max(total, rows.length) };
}
