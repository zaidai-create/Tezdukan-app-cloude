"use client";

import { Bold, EyeOff, Heading2, Link2, List, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PatchValue } from "../core/types";
import { ActionButton } from "../ui/action-button";
import { Panel } from "../ui/panel";
import { useChanges } from "../ui/use-changes";
import { type ContentLocale, localeWriting } from "./locales";

type Marks = "heading" | "list" | "bold" | "link";

/** Puts a mark around what is selected, or in front of every selected line. */
function mark(text: string, from: number, to: number, kind: Marks, linkWords: string) {
  if (kind === "bold" || kind === "link") {
    const picked = text.slice(from, to) || (kind === "link" ? linkWords : "");
    const [before, after] = kind === "bold" ? ["**", "**"] : ["[", "](/)"];
    return {
      text: `${text.slice(0, from)}${before}${picked}${after}${text.slice(to)}`,
      from: from + before.length,
      to: from + before.length + picked.length,
    };
  }
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const sign = kind === "heading" ? "## " : "- ";
  const lines = text.slice(start, to).split("\n");
  const marked = lines.every((line) => line.startsWith(sign))
    ? lines.map((line) => line.slice(sign.length))
    : lines.map((line) => (line.trim() ? `${sign}${line.replace(/^(#+|[-*•])\s+/, "")}` : line));
  const next = marked.join("\n");
  return {
    text: `${text.slice(0, start)}${next}${text.slice(to)}`,
    from: start,
    to: start + next.length,
  };
}

/**
 * Writes one legal page in one language, with the page beside it as people will read it. Until
 * it is shown to people, the app keeps its own words.
 */
export function PageEditor({
  slug,
  locale,
  page,
  builtIn,
}: {
  slug: string;
  locale: ContentLocale;
  page: { id: string; title: string; body: string; published: boolean } | null;
  builtIn: { title: string; body: string };
}) {
  const t = useTranslations("admin");
  const { run, pending } = useChanges();
  const start = page ?? builtIn;
  const [title, setTitle] = useState(start.title);
  const [body, setBody] = useState(start.body);
  const [missing, setMissing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const dir = localeWriting[locale];
  const dirty = title.trim() !== start.title || body.trim() !== start.body.trim();
  const live = page?.published === true;

  const save = (published: boolean) => {
    if (!title.trim() || !body.trim()) return setMissing(true);
    const words: Record<string, PatchValue> = { title: title.trim(), body_md: body.trim() };
    void run([
      {
        kind: "entity",
        target: { entity: "page", id: page?.id ?? null },
        patch: page
          ? {
              ...(dirty ? words : null),
              ...(published !== live ? { is_published: published } : null),
            }
          : { slug, locale, ...words, is_published: published },
      },
    ]);
  };

  const put = (kind: Marks) => {
    const box = area.current;
    if (!box) return;
    const next = mark(body, box.selectionStart, box.selectionEnd, kind, t("content.linkWords"));
    setBody(next.text);
    requestAnimationFrame(() => {
      box.focus();
      box.setSelectionRange(next.from, next.to);
    });
  };

  const tools = [
    { kind: "heading", icon: Heading2 },
    { kind: "list", icon: List },
    { kind: "bold", icon: Bold },
    { kind: "link", icon: Link2 },
  ] as const;

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
      <Panel>
        <div className="grid grid-cols-1 gap-4 pt-4 lg:pt-5">
          <div className="grid grid-cols-1 gap-1.5">
            <label htmlFor="page-title" className="text-sm font-semibold text-ink">
              {t("fields.title")}
            </label>
            <Input
              id="page-title"
              value={title}
              dir={dir}
              maxLength={120}
              disabled={pending}
              aria-invalid={(missing && !title.trim()) || undefined}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="page-body" className="text-sm font-semibold text-ink">
                {t("fields.body_md")}
              </label>
              <div role="toolbar" aria-label={t("content.tools.label")} className="flex gap-1">
                {tools.map(({ kind, icon: Icon }) => (
                  <Button
                    key={kind}
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => put(kind)}
                  >
                    <Icon aria-hidden strokeWidth={1.75} />
                    <span className="max-sm:sr-only">{t(`content.tools.${kind}`)}</span>
                  </Button>
                ))}
              </div>
            </div>
            <Textarea
              ref={area}
              id="page-body"
              value={body}
              dir={dir}
              rows={20}
              maxLength={40_000}
              disabled={pending}
              aria-invalid={(missing && !body.trim()) || undefined}
              className="min-h-96"
              onChange={(event) => setBody(event.target.value)}
            />
            {missing && (!title.trim() || !body.trim()) ? (
              <p className="text-sm text-danger-ink">{t("form.problems.required")}</p>
            ) : (
              <p className="text-sm text-muted">{t("content.writeHint")}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {title.trim() !== builtIn.title || body.trim() !== builtIn.body.trim() ? (
              <Button
                variant="ghost"
                disabled={pending}
                className="me-auto"
                onClick={() => {
                  setTitle(builtIn.title);
                  setBody(builtIn.body);
                }}
              >
                <RotateCcw aria-hidden strokeWidth={1.75} />
                {t("content.startAgain")}
              </Button>
            ) : null}
            {live ? (
              <>
                <ActionButton
                  size="md"
                  change={{
                    kind: "entity",
                    target: { entity: "page", id: page.id },
                    patch: { is_published: false },
                  }}
                  ask={{
                    title: t("content.hideTitle"),
                    body: t("content.hideBody"),
                    confirm: t("content.hide"),
                  }}
                >
                  <EyeOff aria-hidden strokeWidth={1.75} />
                  {t("content.hide")}
                </ActionButton>
                <Button loading={pending} disabled={!dirty} onClick={() => save(true)}>
                  {t("form.save")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  disabled={pending || (page !== null && !dirty)}
                  onClick={() => save(false)}
                >
                  {t("content.saveDraft")}
                </Button>
                <Button loading={pending} onClick={() => save(true)}>
                  {t("content.show")}
                </Button>
              </>
            )}
          </div>
        </div>
      </Panel>
      <figure className="grid grid-cols-1 gap-2 lg:sticky lg:top-24">
        <figcaption className="px-1 text-sm font-semibold text-muted">
          {t("content.preview")}
        </figcaption>
        <div
          dir={dir}
          lang={locale}
          className="solid max-h-[70dvh] overflow-y-auto rounded-[28px] border border-border bg-canvas p-4 shadow-raised"
        >
          <h2 className="mb-4 font-heading text-2xl font-bold text-ink">{title}</h2>
          <div className="rounded-lg border border-border/60 bg-surface p-4 shadow-card">
            <Markdown source={body} />
          </div>
        </div>
      </figure>
    </div>
  );
}
