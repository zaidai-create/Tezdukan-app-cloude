import "server-only";
import { read } from "../core/rpc";
import { bookSchema, moneySchema } from "./schemas";

export const LINES_PER_PAGE = 40;

export const getMoney = ({ from, to }: { from: string; to: string }) =>
  read("admin_money", { p_from: from, p_to: to }, moneySchema);

/** A dukan's book with TezDukan, the newest line first. */
export const getBook = (shopId: string, page = 1, size = LINES_PER_PAGE) =>
  read("admin_dues", { p_shop_id: shopId, p_limit: size, p_offset: (page - 1) * size }, bookSchema);

/** The most lines the database gives in one answer. */
const MOST = 1000;

/** Every line from a day on, however many pages that takes. */
export async function getBookSince(shopId: string, from: string) {
  const book = await getBook(shopId, 1, MOST);
  const rows = [...book.rows];
  for (let page = 2; rows.length < book.total; page += 1) {
    const oldest = rows.at(-1);
    if (!oldest || oldest.happened_on < from) break;
    const next = await getBook(shopId, page, MOST);
    if (next.rows.length === 0) break;
    rows.push(...next.rows);
  }
  return { ...book, rows };
}
