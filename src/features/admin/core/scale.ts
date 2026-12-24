/** Numbers for chart axes: round tops, short labels. */

/** The next round number (1, 2, 4, 5 × a power of ten) at or above a value; halves stay round. */
export function cleanTop(value: number): number {
  if (value <= 0) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 4, 5, 10]) {
    const top = step * power;
    if (top >= value) return Math.max(top, 2);
  }
  return 10 * power;
}

/** 1,200 stays itself; from ten thousand on it is 12K, 1.2M. */
export function compact(value: number): string {
  if (value < 10_000) {
    return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 1 }).format(value);
  }
  const [size, letter] = value >= 1_000_000 ? [1_000_000, "M"] : [1_000, "K"];
  return `${Number((value / size).toFixed(1))}${letter}`;
}

/** A line through `values` for a box of `width` × `height`, drawn from the start to the end. */
export function linePath(values: readonly number[], width: number, height: number): string {
  if (values.length < 2) return "";
  const top = Math.max(...values, 1);
  const step = width / (values.length - 1);
  return values
    .map((value, index) => {
      const x = Number((index * step).toFixed(1));
      const y = Number((height - (value / top) * height).toFixed(1));
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");
}
