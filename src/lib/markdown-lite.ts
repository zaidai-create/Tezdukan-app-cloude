/**
 * The few marks the team may use when writing a page in the control panel: "## " headings,
 * "- " lists, **bold** and [links](/terms). Parsed into data, never into HTML, so nothing
 * typed there can run in a reader's browser.
 */
export type Inline = { text: string; bold?: boolean; href?: string };
export type Block =
  | { type: "heading"; text: string }
  | { type: "paragraph"; inlines: Inline[] }
  | { type: "list"; items: Inline[][] };

const token = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
const safeHref = (href: string) => /^(https:\/\/|\/(?!\/)|mailto:|tel:)/.test(href);

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(token)) {
    if (match.index > at) out.push({ text: text.slice(at, match.index) });
    const [whole, bold, label, href] = match;
    if (bold !== undefined) out.push({ text: bold, bold: true });
    else if (label !== undefined && href !== undefined && safeHref(href)) {
      out.push({ text: label, href });
    } else out.push({ text: label ?? whole });
    at = match.index + whole.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", inlines: parseInline(paragraph.join(" ")) });
    }
    paragraph = [];
  };
  for (const raw of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    const item = /^[-*•]\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      flush();
      blocks.push({ type: "heading", text: heading[1] });
    } else if (item?.[1]) {
      flush();
      const last = blocks.at(-1);
      if (last?.type === "list") last.items.push(parseInline(item[1]));
      else blocks.push({ type: "list", items: [parseInline(item[1])] });
    } else if (line === "") {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
