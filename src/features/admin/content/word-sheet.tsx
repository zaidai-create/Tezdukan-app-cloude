"use client";

import { Pencil, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { tryText } from "@/i18n/check-text";
import { localeNames } from "@/i18n/locales";
import { Field } from "../ui/fields";
import { useChanges } from "../ui/use-changes";
import { contentLocales, type ContentLocale, localeWriting } from "./locales";
import type { Word } from "./words";

const LONGEST = 2000;

/** One text in every language, with the words it came with and how it will read. */
export function WordSheet({ word }: { word: Word }) {
  const t = useTranslations("admin");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button variant="ghost" size="icon" onClick={() => setOpen(true)}>
        <Pencil aria-hidden strokeWidth={1.75} />
        <span className="sr-only">{t("catalog.edit", { name: word.texts.en.reads })}</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>{t("content.editWord")}</SheetTitle>
            <p className="text-sm text-muted">{t(`content.parts.${word.part}`)}</p>
          </SheetHeader>
          <WordForm word={word} onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function WordForm({ word, onDone }: { word: Word; onDone: () => void }) {
  const t = useTranslations("admin");
  const { run, pending } = useChanges();
  const start = (locale: ContentLocale) => word.texts[locale].own ?? word.texts[locale].original;
  const [now, setNow] = useState<Record<ContentLocale, string>>(() => ({
    en: start("en"),
    ur: start("ur"),
    "ur-Latn": start("ur-Latn"),
  }));
  const changed = contentLocales.filter((locale) => now[locale].trim() !== start(locale).trim());
  const tries = Object.fromEntries(
    contentLocales.map((locale) => [
      locale,
      now[locale].trim() === ""
        ? { problem: null, reads: word.texts[locale].original }
        : tryText(locale, word.texts[locale].original, now[locale]),
    ]),
  ) as Record<ContentLocale, ReturnType<typeof tryText>>;
  const wrong = changed.some((locale) => tries[locale].problem !== null);

  const save = async () => {
    const answer = await run(
      changed.map((locale) => {
        const text = now[locale].trim();
        return {
          kind: "text" as const,
          target: { locale, key: word.key },
          // The same words as before, or none at all: the app's own words again.
          patch: { value: text === word.texts[locale].original ? "" : text },
        };
      }),
    );
    if (answer.ok) onDone();
  };

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed.length > 0 && !wrong) void save();
      }}
    >
      <SheetBody className="flex flex-col gap-6">
        {/[{<]/.test(word.texts.en.original) ? (
          <p className="rounded-lg bg-awning-soft px-3.5 py-2.5 text-sm text-pretty text-awning-ink">
            {t("content.marksHint")}
          </p>
        ) : null}
        {contentLocales.map((locale) => {
          const { original } = word.texts[locale];
          const result = tries[locale];
          const own = now[locale].trim() !== original.trim() && now[locale].trim() !== "";
          return (
            <div key={locale} className="grid grid-cols-1 gap-1.5">
              <Field
                spec={{
                  kind: "long",
                  name: locale,
                  label: localeNames[locale],
                  max: LONGEST,
                  rows: original.length > 90 ? 5 : 2,
                  dir: localeWriting[locale],
                }}
                value={now[locale]}
                problem={result.problem ? t(`content.problems.${result.problem}`) : null}
                disabled={pending}
                onChange={(value) =>
                  setNow((current) => ({
                    ...current,
                    [locale]: typeof value === "string" ? value : "",
                  }))
                }
                corner={
                  own ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => setNow((current) => ({ ...current, [locale]: original }))}
                    >
                      <RotateCcw aria-hidden strokeWidth={1.75} />
                      {t("content.putBack")}
                    </Button>
                  ) : undefined
                }
              />
              {own ? (
                <p className="text-sm text-pretty text-muted">
                  {t("content.original")} <bdi lang={locale}>{original}</bdi>
                </p>
              ) : null}
              {result.problem === null && result.reads !== now[locale].trim() ? (
                <p className="text-sm text-pretty text-muted">
                  {t("content.reads")} <bdi lang={locale}>{result.reads}</bdi>
                </p>
              ) : null}
            </div>
          );
        })}
        <p dir="ltr" className="num text-sm break-all text-muted">
          {word.key}
        </p>
      </SheetBody>
      <div className="pb-safe flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3">
        <Button
          type="submit"
          disabled={changed.length === 0 || wrong}
          loading={pending}
          className="min-w-32"
        >
          {t("form.save")}
        </Button>
      </div>
    </form>
  );
}
