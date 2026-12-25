/** "Chrome" and "Windows" out of the long line a browser sends about itself. */
export function readAgent(agent: string | null): {
  browser: string | null;
  system: string | null;
  phone: boolean;
} {
  const text = agent ?? "";
  const first = (list: readonly (readonly [RegExp, string])[]) =>
    list.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  const system = first([
    [/iPhone|iPod/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/CrOS/, "ChromeOS"],
    [/Mac OS X|Macintosh/, "Mac"],
    [/Linux/, "Linux"],
  ]);
  // Most browsers also call themselves Chrome and Safari, so the narrow names come first.
  const browser = first([
    [/; wv\)|TezDukan/, "TezDukan app"],
    [/Edg(e|A|iOS)?\//, "Edge"],
    [/OPR\/|Opera/, "Opera"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/Firefox\/|FxiOS\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ]);
  return { browser, system, phone: /iPhone|iPod|Android.*Mobile/.test(text) };
}
