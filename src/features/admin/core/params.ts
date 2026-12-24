/** Small helpers for pages whose filters live in the address. */

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export type Params = Record<string, string | string[] | undefined>;

/** First value of a search param that may repeat. */
export const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/** One of a known list, or the first of it. */
export function oneOf<const T extends readonly string[]>(
  options: T,
  value: string | string[] | undefined,
): T[number] {
  const wanted = first(value);
  return options.find((option) => option === wanted) ?? (options[0] as T[number]);
}

/** An id from the address, or null: a broken link shows the list instead of an error. */
export function idOf(value: string | string[] | undefined): string | null {
  const wanted = first(value) ?? "";
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(wanted) ? wanted : null;
}

export const pageOf = (value: string | string[] | undefined): number => {
  const wanted = Number(first(value));
  return Number.isInteger(wanted) && wanted > 1 && wanted < 10_000 ? wanted : 1;
};

/** The same page with some params changed; null or empty takes one away. */
export function hrefWith(
  path: string,
  params: Params,
  change: Record<string, string | number | null | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...change })) {
    const single = Array.isArray(value) ? value[0] : value;
    if (single !== null && single !== undefined && single !== "") query.set(key, String(single));
  }
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
