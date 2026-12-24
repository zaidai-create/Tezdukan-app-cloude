const wordsOf = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/**
 * How well a typed text fits a name: 0 is not at all. Every typed word has to be there as typed
 * (a looser match finds "Water" for "tea" and "Team" for "madina"), and a name that begins with
 * it comes before one that only has it somewhere.
 */
export function fit(query: string, name: string, more = ""): number {
  const words = wordsOf(query);
  const first = words[0];
  if (first === undefined) return 1;
  const low = name.toLowerCase();
  const all = `${low} ${more.toLowerCase()}`;
  if (!words.every((word) => all.includes(word))) return 0;
  if (low.startsWith(first)) return 4;
  if (low.split(/[\s(/-]+/).some((part) => part.startsWith(first))) return 3;
  return low.includes(first) ? 2 : 1;
}

/** The options that fit, the best ones first and otherwise in the order they came. */
export function bestFirst<T extends { label: string; hint?: string }>(
  options: T[],
  query: string,
): T[] {
  if (wordsOf(query).length === 0) return options;
  return options
    .map((option) => ({ option, score: fit(query, option.label, option.hint) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ option }) => option);
}
