import { Link } from "@/i18n/navigation";
import { type Inline, parseMarkdown } from "@/lib/markdown-lite";

function Inlines({ inlines }: { inlines: Inline[] }) {
  return inlines.map((part, index) => {
    if (part.href?.startsWith("/")) {
      return (
        <Link key={index} href={part.href} className="font-semibold text-primary-strong underline">
          {part.text}
        </Link>
      );
    }
    if (part.href) {
      return (
        <a
          key={index}
          href={part.href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary-strong underline"
        >
          {part.text}
        </a>
      );
    }
    return part.bold ? <strong key={index}>{part.text}</strong> : part.text;
  });
}

/** A page written by the team in the control panel. */
export function Markdown({ source }: { source: string }) {
  return (
    <div dir="auto" className="flex flex-col gap-3 text-base text-pretty text-ink/80">
      {parseMarkdown(source).map((block, index) =>
        block.type === "heading" ? (
          <h2 key={index} className="mt-2 font-heading text-lg font-semibold text-ink first:mt-0">
            {block.text}
          </h2>
        ) : block.type === "list" ? (
          <ul key={index} className="flex list-disc flex-col gap-1 ps-5 marker:text-primary">
            {block.items.map((item, at) => (
              <li key={at}>
                <Inlines inlines={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={index}>
            <Inlines inlines={block.inlines} />
          </p>
        ),
      )}
    </div>
  );
}
