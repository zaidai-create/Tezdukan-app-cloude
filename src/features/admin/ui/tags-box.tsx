"use client";

import { cn } from "cn";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { fieldClass } from "@/components/ui/input";
import type { FieldProps } from "./fields";

/** Limits match private.clean_tags(). */
const MOST = 12;
const LETTERS = 24;
const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Words of one's own: type and press Enter, or tap one that is used already. */
export function TagsBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"tags">) {
  const t = useTranslations("admin.form");
  const [text, setText] = useState("");
  const tags = Array.isArray(value) ? value : [];
  const full = tags.length >= MOST;

  const add = (word: string) => {
    const tag = word.trim().replace(/\s+/g, " ").slice(0, LETTERS);
    setText("");
    if (!tag || full || tags.some((item) => same(item, tag))) return;
    // Spelled the way it is spelled already.
    onChange([...tags, spec.known.find((item) => same(item, tag)) ?? tag]);
  };
  const wanted = text.trim().toLocaleLowerCase();
  const offers = spec.known
    .filter((item) => !tags.some((tag) => same(tag, item)))
    .filter((item) => item.toLocaleLowerCase().includes(wanted))
    .slice(0, 8);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        className={cn(
          fieldClass,
          "flex h-auto min-h-12 flex-wrap items-center gap-1.5 px-2 py-1.5",
          "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
        )}
      >
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-9 max-w-full items-center gap-0.5 rounded-full bg-primary-soft ps-3 text-sm font-semibold text-primary-strong"
          >
            <bdi className="truncate">{tag}</bdi>
            <button
              type="button"
              disabled={disabled}
              aria-label={t("removeTag", { tag })}
              onClick={() => onChange(tags.filter((item) => item !== tag))}
              className="flex size-9 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="size-3.5" strokeWidth={2} />
            </button>
          </span>
        ))}
        <input
          id={id}
          dir="auto"
          value={text}
          maxLength={LETTERS}
          disabled={disabled || full}
          aria-invalid={invalid || undefined}
          placeholder={full ? "" : t("addTag")}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              add(text);
            } else if (event.key === "Backspace" && text === "" && tags.length > 0) {
              onChange(tags.slice(0, -1));
            }
          }}
          // Leaving the box keeps the word too: on a phone there may be no Enter key.
          onBlur={() => add(text)}
          className="h-9 min-w-28 flex-1 bg-transparent px-1.5 text-base text-ink outline-none placeholder:text-muted"
        />
      </div>
      {offers.length > 0 && !full ? (
        <div className="flex flex-wrap gap-1.5">
          {offers.map((tag) => (
            <button
              key={tag}
              type="button"
              disabled={disabled}
              // Before the box is left, or its half-typed word would be added as well.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add(tag)}
              className="inline-flex h-9 max-w-full items-center gap-1 rounded-full border border-border px-3 text-sm font-semibold text-ink outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus aria-hidden className="size-3.5 shrink-0 text-muted" strokeWidth={2} />
              <bdi className="truncate">{tag}</bdi>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
