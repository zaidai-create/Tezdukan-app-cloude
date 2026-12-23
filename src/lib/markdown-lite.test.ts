import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "./markdown-lite";

describe("parseMarkdown", () => {
  it("reads headings, paragraphs and lists", () => {
    expect(parseMarkdown("## Orders\nPay on\ndelivery.\n\n- One\n- **Two**\n\nEnd")).toEqual([
      { type: "heading", text: "Orders" },
      { type: "paragraph", inlines: [{ text: "Pay on delivery." }] },
      { type: "list", items: [[{ text: "One" }], [{ text: "Two", bold: true }]] },
      { type: "paragraph", inlines: [{ text: "End" }] },
    ]);
  });

  it("keeps only safe links and never reads HTML", () => {
    expect(parseInline("See [terms](/terms) or [this](javascript:alert)")).toEqual([
      { text: "See " },
      { text: "terms", href: "/terms" },
      { text: " or " },
      { text: "this" },
    ]);
    expect(parseInline("[x](//evil.example)")).toEqual([{ text: "x" }]);
    expect(parseInline("<b>hi</b>")).toEqual([{ text: "<b>hi</b>" }]);
  });
});
