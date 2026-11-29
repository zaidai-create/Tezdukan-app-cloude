"use client";

import { cn } from "cn";
import { Check, Megaphone } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Awning } from "@/components/brand/awning";
import { brandThemes, themeClass, type BrandTheme } from "../schemas";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

/** Six theme colours as big swatches; the chosen one is ticked. */
export function ThemeSwatches({
  value,
  onChange,
}: {
  value: BrandTheme;
  onChange: (theme: BrandTheme) => void;
}) {
  const t = useTranslations("storeDesign");
  return (
    <div role="radiogroup" aria-label={t("theme")} className="grid grid-cols-6 gap-2">
      {brandThemes.map((theme) => {
        const on = theme === value;
        return (
          <button
            key={theme}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={t(`themes.${theme}`)}
            onClick={() => onChange(theme)}
            className={cn(
              "relative flex aspect-square items-center justify-center rounded-2xl text-on-forest shadow-card transition-transform duration-150 active:scale-95",
              themeClass[theme],
              on && "ring-[3px] ring-ink ring-offset-2 ring-offset-canvas",
            )}
          >
            {on ? <Check aria-hidden className="size-6" strokeWidth={2.5} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The storefront as shoppers will see it: banner (or the theme colour with the awning), logo,
 * name and tagline, the announcement strip in the theme colour, and the gallery.
 */
export function BrandPreview({
  theme,
  name,
  tagline,
  coverUrl,
  logoUrl,
  announcement,
  galleryUrls = [],
}: {
  theme: BrandTheme;
  name: string;
  tagline?: string | null;
  coverUrl?: string | null;
  logoUrl?: string | null;
  announcement?: string | null;
  galleryUrls?: string[];
}) {
  return (
    <div className="overflow-hidden rounded-[22px] border border-border/60 bg-surface shadow-raised">
      {announcement ? (
        <p
          className={cn(
            "flex items-center gap-2 px-4 py-2 text-sm font-semibold text-on-forest",
            themeClass[theme],
          )}
        >
          <Megaphone aria-hidden className="size-4 shrink-0" />
          <span className="line-clamp-2">{announcement}</span>
        </p>
      ) : null}
      <div
        className={cn("relative aspect-[16/7] w-full", coverUrl ? "bg-subtle" : themeClass[theme])}
      >
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 640px, 100vw"
            unoptimized={coverUrl.startsWith("blob:")}
            className="object-cover"
          />
        ) : (
          <Awning className="absolute inset-x-0 top-0" height={18} />
        )}
      </div>
      <div className="flex items-end gap-3 px-4 pb-4">
        <span
          className={cn(
            "relative -mt-9 flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-2xl font-heading text-xl font-bold text-on-forest shadow-raised ring-4 ring-surface",
            themeClass[theme],
          )}
        >
          {logoUrl ? (
            <Image
              src={logoUrl}
              alt=""
              fill
              sizes="72px"
              unoptimized={logoUrl.startsWith("blob:")}
              className="bg-surface object-cover"
            />
          ) : (
            initials(name)
          )}
        </span>
        <span className="min-w-0 pt-2">
          <span className="block truncate font-heading text-xl font-bold text-ink">{name}</span>
          {tagline ? <span className="line-clamp-2 text-sm text-muted">{tagline}</span> : null}
        </span>
      </div>
      {galleryUrls.length > 0 ? (
        <div className="flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-4">
          {galleryUrls.map((url) => (
            <span
              key={url}
              className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-subtle"
            >
              <Image
                src={url}
                alt=""
                fill
                sizes="80px"
                unoptimized={url.startsWith("blob:")}
                className="object-cover"
              />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
