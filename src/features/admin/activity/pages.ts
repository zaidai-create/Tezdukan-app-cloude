/** Lines of the log on one page. */
export const LINES = 40;
/** Asked for at a time: a few more, to see whether older ones exist and where the page can end. */
export const ASKED = LINES + 20;

/**
 * Where a page of the log ends. Lines written in the same moment (one change that touched
 * several things) stay together, because the next page starts before the last line's time.
 */
export function pageOfLines<Line extends { created_at: string }>(
  lines: readonly Line[],
): { lines: Line[]; before: string | null } {
  const cut = lines.findIndex(
    (line, index) => index >= LINES && line.created_at !== lines[index - 1]?.created_at,
  );
  if (cut === -1) {
    // Nothing older, unless the answer itself was full.
    const last = lines.length >= ASKED ? lines.at(-1) : undefined;
    return { lines: [...lines], before: last?.created_at ?? null };
  }
  return { lines: lines.slice(0, cut), before: lines[cut - 1]?.created_at ?? null };
}
